//! Finds how large each image is drawn, by following the page content. An image's pixels
//! divided by its largest drawn size is its real resolution.

use std::collections::{HashMap, HashSet};

use lopdf::{Dictionary, Document, Object, ObjectId, Stream};

use super::{array, deref, dict_of, field, number};

/// Forms can nest and repeat; a real document stays far below these.
const MAX_DEPTH: usize = 12;
const MAX_STREAMS: usize = 20_000;

/// Largest size an image is drawn at, in PDF points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Drawn {
    pub width: f32,
    pub height: f32,
}

#[derive(Default)]
pub struct Usage {
    pub drawn: HashMap<ObjectId, Drawn>,
    /// The images in `drawn`, in the order they first appear.
    pub order: Vec<ObjectId>,
    /// Images also used in places this does not measure. Their resolution is left alone.
    pub unknown: HashSet<ObjectId>,
}

type Matrix = [f32; 6];
const IDENTITY: Matrix = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// `a` applied first, then `b`.
fn multiply(a: Matrix, b: Matrix) -> Matrix {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

fn matrix(doc: &Document, dict: &Dictionary) -> Matrix {
    let values: Vec<f32> = array(doc, dict, b"Matrix")
        .iter()
        .filter_map(|n| number(deref(doc, n)))
        .collect();
    values.try_into().unwrap_or(IDENTITY)
}

/// `pages` are page dictionaries with their inherited attributes filled in.
pub fn measure<'a>(doc: &Document, pages: impl Iterator<Item = &'a Dictionary>) -> Usage {
    let mut walk = Walk {
        doc,
        usage: Usage::default(),
        streams: 0,
    };
    for page in pages {
        let unit = number(field(doc, page, b"UserUnit")).unwrap_or(1.0);
        let ctm = [unit, 0.0, 0.0, unit, 0.0, 0.0];
        if let Some(resources) = dict_of(doc, field(doc, page, b"Resources")) {
            match contents(doc, page) {
                Some(content) => walk.stream(&content, resources, ctm, 0),
                None => walk.mark_unknown(resources, 0),
            }
        }
        for annotation in array(doc, page, b"Annots") {
            if let Some(a) = dict_of(doc, annotation)
                && let Some(looks) = dict_of(doc, field(doc, a, b"AP"))
            {
                walk.mark_appearances(looks, 0);
            }
        }
    }
    walk.usage
}

/// All content of a page, joined. `None` if any part cannot be read.
pub fn contents(doc: &Document, page: &Dictionary) -> Option<Vec<u8>> {
    let mut all = Vec::new();
    match field(doc, page, b"Contents") {
        Object::Stream(s) => all = s.get_plain_content().ok()?,
        Object::Array(parts) => {
            for part in parts {
                if let Object::Stream(s) = deref(doc, part) {
                    all.extend(s.get_plain_content().ok()?);
                    all.push(b'\n');
                }
            }
        }
        _ => {}
    }
    Some(all)
}

struct Walk<'a> {
    doc: &'a Document,
    usage: Usage,
    streams: usize,
}

impl Walk<'_> {
    fn stream(&mut self, content: &[u8], resources: &Dictionary, base: Matrix, depth: usize) {
        let doc = self.doc;
        self.streams += 1;
        if depth > MAX_DEPTH || self.streams > MAX_STREAMS {
            self.mark_unknown(resources, 0);
            return;
        }
        let objects = dict_of(doc, field(doc, resources, b"XObject"));
        let mut ctm = base;
        let mut stack = Vec::new();
        scan(content, |op, numbers, name| match op {
            b"q" => stack.push(ctm),
            b"Q" => ctm = stack.pop().unwrap_or(ctm),
            b"cm" => {
                if let Ok(m) = Matrix::try_from(numbers) {
                    ctm = multiply(m, ctm);
                }
            }
            b"Do" => {
                let Some(object) = objects.and_then(|o| o.get(name).ok()) else {
                    return;
                };
                let Object::Stream(s) = deref(doc, object) else {
                    return;
                };
                if is(doc, s, b"Image") {
                    if let Object::Reference(id) = object {
                        self.image(*id, ctm);
                    }
                } else if is(doc, s, b"Form") {
                    self.form(s, resources, ctm, depth);
                }
            }
            _ => {}
        });

        // Patterns are drawn relative to the start of this stream, not to the current matrix.
        if let Some(patterns) = dict_of(doc, field(doc, resources, b"Pattern")) {
            for (_, pattern) in patterns.iter() {
                if let Object::Stream(s) = deref(doc, pattern) {
                    self.form(s, resources, base, depth);
                }
            }
        }
        self.mark_masks(resources);
    }

    fn form(&mut self, form: &Stream, parent: &Dictionary, ctm: Matrix, depth: usize) {
        let resources = dict_of(self.doc, field(self.doc, &form.dict, b"Resources"));
        let resources = resources.unwrap_or(parent);
        let ctm = multiply(matrix(self.doc, &form.dict), ctm);
        match form.get_plain_content() {
            Ok(content) => self.stream(&content, resources, ctm, depth + 1),
            Err(_) => self.mark_unknown(resources, 0),
        }
    }

    fn image(&mut self, id: ObjectId, ctm: Matrix) {
        let (width, height) = (ctm[0].hypot(ctm[1]), ctm[2].hypot(ctm[3]));
        let d = self.usage.drawn.entry(id).or_insert_with(|| {
            self.usage.order.push(id);
            Drawn {
                width: 0.0,
                height: 0.0,
            }
        });
        d.width = d.width.max(width);
        d.height = d.height.max(height);
    }

    /// Groups used as soft masks are placed by the matrix at the time they are chosen.
    fn mark_masks(&mut self, resources: &Dictionary) {
        let doc = self.doc;
        let Some(states) = dict_of(doc, field(doc, resources, b"ExtGState")) else {
            return;
        };
        for (_, state) in states.iter() {
            if let Some(state) = dict_of(doc, state)
                && let Some(mask) = dict_of(doc, field(doc, state, b"SMask"))
                && let Some(group) = dict_of(doc, field(doc, mask, b"G"))
                && let Some(inner) = dict_of(doc, field(doc, group, b"Resources"))
            {
                self.mark_unknown(inner, 0);
            }
        }
    }

    /// Appearance streams, or dictionaries of them.
    fn mark_appearances(&mut self, looks: &Dictionary, depth: usize) {
        let doc = self.doc;
        for (_, look) in looks.iter() {
            match deref(doc, look) {
                Object::Stream(s) => {
                    if let Some(r) = dict_of(doc, field(doc, &s.dict, b"Resources")) {
                        self.mark_unknown(r, 0);
                    }
                }
                Object::Dictionary(d) if depth < 2 => self.mark_appearances(d, depth + 1),
                _ => {}
            }
        }
    }

    fn mark_unknown(&mut self, resources: &Dictionary, depth: usize) {
        let doc = self.doc;
        let Some(objects) = dict_of(doc, field(doc, resources, b"XObject")) else {
            return;
        };
        for (_, object) in objects.iter() {
            let Object::Stream(s) = deref(doc, object) else {
                continue;
            };
            if is(doc, s, b"Form") {
                if depth < 4
                    && let Some(inner) = dict_of(doc, field(doc, &s.dict, b"Resources"))
                {
                    self.mark_unknown(inner, depth + 1);
                }
            } else if let Object::Reference(id) = object {
                self.usage.unknown.insert(*id);
            }
        }
    }
}

pub fn is(doc: &Document, s: &Stream, subtype: &[u8]) -> bool {
    matches!(field(doc, &s.dict, b"Subtype").as_name(), Ok(n) if n == subtype)
}

/// How many `q` are still open at the end.
pub fn open_states(content: &[u8]) -> usize {
    let mut open = 0usize;
    scan(content, |op, _, _| match op {
        b"q" => open += 1,
        b"Q" => open = open.saturating_sub(1),
        _ => {}
    });
    open
}

/// Reads a content stream just far enough to see its operators. `each` gets the operator, the
/// numbers before it, and the last name before it.
pub fn scan(content: &[u8], mut each: impl FnMut(&[u8], &[f32], &[u8])) {
    const SPACE: &[u8] = b" \t\r\n\x0c\0";
    const DELIMITER: &[u8] = b"()<>[]{}/%";
    let regular = |c: u8| !SPACE.contains(&c) && !DELIMITER.contains(&c);
    let end_of = |from: usize| {
        content[from..]
            .iter()
            .position(|&c| !regular(c))
            .map_or(content.len(), |n| from + n)
    };

    let mut numbers: Vec<f32> = Vec::new();
    let mut name: Vec<u8> = Vec::new();
    let mut i = 0;
    while let Some(&c) = content.get(i) {
        match c {
            b'%' => {
                while content.get(i).is_some_and(|c| !b"\r\n".contains(c)) {
                    i += 1;
                }
            }
            b'(' => i = end_of_string(content, i),
            b'<' if content.get(i + 1) == Some(&b'<') => i += 2,
            b'<' => {
                while content.get(i).is_some_and(|c| *c != b'>') {
                    i += 1;
                }
                i += 1;
            }
            b'/' => {
                let end = end_of(i + 1);
                name = unescape(&content[i + 1..end]);
                i = end;
            }
            c if regular(c) => {
                let end = end_of(i);
                let word = &content[i..end];
                i = end;
                let value = std::str::from_utf8(word).ok().and_then(|w| w.parse().ok());
                match value {
                    Some(n) if !c.is_ascii_alphabetic() => numbers.push(n),
                    _ => {
                        each(word, &numbers, &name);
                        numbers.clear();
                        name.clear();
                        if word == b"ID" {
                            i = end_of_inline_image(content, i);
                        }
                    }
                }
            }
            _ => i += 1,
        }
    }
}

fn end_of_string(content: &[u8], start: usize) -> usize {
    let (mut i, mut depth) = (start, 0);
    while let Some(c) = content.get(i) {
        match c {
            b'\\' => i += 1,
            b'(' => depth += 1,
            b')' => depth -= 1,
            _ => {}
        }
        i += 1;
        if depth == 0 {
            break;
        }
    }
    i
}

/// Position after the `EI` that ends inline image data. The data is binary, so an `EI` only
/// counts if what follows looks like page content again.
fn end_of_inline_image(content: &[u8], start: usize) -> usize {
    let space = |c: &u8| b" \t\r\n\0".contains(c);
    let mut i = start + 1;
    while i + 1 < content.len() {
        if &content[i..i + 2] == b"EI"
            && content.get(i - 1).is_some_and(space)
            && content.get(i + 2).is_none_or(space)
            && content[i + 2..]
                .iter()
                .take(12)
                .all(|c| c.is_ascii_graphic() || b" \t\r\n".contains(c))
        {
            return i + 2;
        }
        i += 1;
    }
    content.len()
}

/// `#20` style escapes in names.
fn unescape(name: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(name.len());
    let mut i = 0;
    while i < name.len() {
        let code = (name[i] == b'#')
            .then(|| name.get(i + 1..i + 3))
            .flatten()
            .and_then(|hex| std::str::from_utf8(hex).ok())
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        out.push(code.unwrap_or(name[i]));
        i += if code.is_some() { 3 } else { 1 };
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn operators(content: &[u8]) -> Vec<(String, Vec<f32>, String)> {
        let mut seen = Vec::new();
        scan(content, |op, n, name| {
            seen.push((
                String::from_utf8_lossy(op).into_owned(),
                n.to_vec(),
                String::from_utf8_lossy(name).into_owned(),
            ));
        });
        seen
    }

    #[test]
    fn strings_comments_and_inline_images_hide_their_content() {
        let content = b"q 200 0 0 -.5 1. +2 cm % /No Do\n(a \\) (/No Do) b) Tj <2F> Tj \
            BI /W 2 /H 2 ID \x01 EI \xFF\x00/No Do EI\nQ /A#20b Do";
        let ops = operators(content);
        let names: Vec<&str> = ops.iter().map(|o| o.0.as_str()).collect();
        assert_eq!(names, ["q", "cm", "Tj", "Tj", "BI", "ID", "Q", "Do"]);
        assert_eq!(ops[1].1, [200.0, 0.0, 0.0, -0.5, 1.0, 2.0]);
        assert_eq!(ops[7].2, "A b");
    }

    #[test]
    fn counts_states_left_open() {
        assert_eq!(open_states(b"q q Q q"), 2);
        assert_eq!(open_states(b"Q Q q"), 1);
    }
}
