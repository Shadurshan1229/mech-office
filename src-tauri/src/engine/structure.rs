//! Builds a new PDF from pages of one or more source files (merge, organize, extract, split).
//!
//! The output is assembled from scratch: starting at the kept pages, only the objects they
//! need are copied. References to pages that were left out become null, so a deleted page is
//! really gone from the new file, not just hidden.
//!
//! Not carried over: accessibility tags, page labels, document-level scripts, XFA forms and
//! digital signature values (a signature cannot stay valid once the file changes).

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use lopdf::{
    Dictionary, Document, Object, ObjectId, SaveOptions, Stream, StringFormat, dictionary,
};

use super::error::EngineError;

pub(super) static NULL: Object = Object::Null;
/// Guards against files whose trees are deeper than any real document (or loop).
const MAX_DEPTH: usize = 64;

/// A source file, parsed once and shared by every output made from it.
pub struct Source {
    /// File name without extension, used for the per-file bookmark.
    title: String,
    doc: Document,
    pages: Vec<SourcePage>,
    /// Every page and page-tree node. References to these are never followed.
    tree_ids: HashSet<ObjectId>,
    named_dests: HashMap<Vec<u8>, Object>,
}

struct SourcePage {
    id: ObjectId,
    /// Page dictionary with the attributes it inherits from the page tree filled in.
    dict: Dictionary,
}

/// One output page.
#[derive(Clone, Copy, Debug)]
pub struct PlannedPage {
    pub source: usize,
    pub index: u32,
    /// Clockwise degrees added to the page's own rotation.
    pub rotation: i32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct PlanOptions {
    pub keep_bookmarks: bool,
    pub keep_links: bool,
    pub bookmark_per_file: bool,
    pub normalize_a4: bool,
    pub keep_attachments: bool,
}

impl Source {
    pub fn new(title: String, doc: Document) -> Result<Self, EngineError> {
        let (pages, tree_ids) = read_page_tree(&doc)?;
        let named_dests = read_named_dests(&doc);
        Ok(Self {
            title,
            doc,
            pages,
            tree_ids,
            named_dests,
        })
    }

    pub fn page_count(&self) -> usize {
        self.pages.len()
    }

    pub fn doc(&self) -> &Document {
        &self.doc
    }

    pub fn into_doc(self) -> Document {
        self.doc
    }

    /// Every page with its id. Inherited attributes are filled in.
    pub fn pages(&self) -> impl Iterator<Item = (ObjectId, &Dictionary)> {
        self.pages.iter().map(|p| (p.id, &p.dict))
    }

    /// Page dictionaries with their inherited attributes filled in.
    pub fn page_dicts(&self) -> impl Iterator<Item = &Dictionary> {
        self.pages.iter().map(|p| &p.dict)
    }
}

/// Assembles `plan` into a new document. `on_page` is called before each page and can stop the work.
pub fn build(
    sources: &[Source],
    plan: &[PlannedPage],
    options: PlanOptions,
    mut on_page: impl FnMut(usize) -> Result<(), EngineError>,
) -> Result<Document, EngineError> {
    if plan.is_empty() {
        return Err(EngineError::EmptyPlan);
    }
    let mut out = Output::new();
    let pages_id = out.alloc();
    let page_ids: Vec<ObjectId> = plan.iter().map(|_| out.alloc()).collect();

    // Sources in the order they first appear.
    let mut order: Vec<usize> = Vec::new();
    for p in plan {
        if !order.contains(&p.source) {
            order.push(p.source);
        }
    }
    let single = order.len() == 1;
    let mut outline: Vec<OutlineItem> = Vec::new();
    let mut fields = FormOut::default();
    let mut layers = Layers::default();
    let mut attachments: Vec<(Vec<u8>, Object)> = Vec::new();
    let mut catalog = Dictionary::new();
    let mut version = "1.5".to_owned();
    let mut done = 0;

    for &source_index in &order {
        let source = sources.get(source_index).ok_or(EngineError::Damaged)?;
        let mut src = Scope::new(source);
        let mine: Vec<(usize, PlannedPage)> = plan
            .iter()
            .copied()
            .enumerate()
            .filter(|(_, p)| p.source == source_index)
            .collect();

        // Give every output page an id in the source's own numbering, so links, form fields and
        // annotations can be rewritten before anything is copied. The first use of a page keeps
        // its id; repeats get fresh ones.
        let mut instances: Vec<(ObjectId, usize, PlannedPage, bool)> = Vec::new();
        for (out_index, p) in mine {
            let page = source
                .pages
                .get(p.index as usize)
                .ok_or(EngineError::PageOutOfRange(p.index.saturating_add(1)))?;
            let repeat = src.page_map.contains_key(&page.id);
            let id = if repeat { src.alloc() } else { page.id };
            src.page_map.insert(id, page_ids[out_index]);
            if options.normalize_a4
                && let Some(fit) = Fit::to_a4(&src, &page.dict)
            {
                src.fits.insert(id, fit);
            }
            instances.push((id, out_index, p, repeat));
        }

        let mut page_dicts = Vec::with_capacity(instances.len());
        let mut kept_widgets = HashSet::new();
        for &(id, out_index, p, repeat) in &instances {
            on_page(done)?;
            done += 1;
            let mut dict = source.pages[p.index as usize].dict.clone();
            let own = number(src.field(&dict, b"Rotate")).unwrap_or(0.0) as i32;
            let rotation = ((own + p.rotation).rem_euclid(360) / 90) * 90;
            dict.set("Rotate", i64::from(rotation));
            src.prepare_annotations(&mut dict, id, repeat, options, &mut kept_widgets);
            if let Some(fit) = src.fits.get(&id).copied() {
                src.fit_page(&mut dict, fit)?;
            }
            page_dicts.push((page_ids[out_index], dict));
        }
        src.prune_form(&kept_widgets);

        // Everything below copies from the (edited) source into the output.
        let mut copier = Copier::new(&src, &mut out);
        for (out_id, dict) in page_dicts {
            let mut dict = copier.dict(&dict);
            dict.set("Type", Object::Name(b"Page".to_vec()));
            dict.set("Parent", Object::Reference(pages_id));
            copier
                .out
                .doc
                .objects
                .insert(out_id, Object::Dictionary(dict));
        }
        fields.add(&mut copier, single);
        layers.add(&mut copier, single);
        if options.keep_attachments {
            for (name, value) in src.attachments() {
                attachments.push((name, copier.value(&value)));
            }
        }

        let mut items = if options.keep_bookmarks {
            src.outline()
                .into_iter()
                .filter_map(|item| copier.outline_item(item))
                .collect()
        } else {
            Vec::new()
        };
        if options.bookmark_per_file {
            let first = instances.iter().map(|i| i.1).min().unwrap_or(0);
            items = vec![OutlineItem {
                attrs: dictionary! {
                    "Title" => text_string(&source.title),
                    "Dest" => vec![Object::Reference(page_ids[first]), "XYZ".into(), NULL.clone(), NULL.clone(), NULL.clone()],
                },
                open: false,
                children: items,
            }];
        }
        outline.append(&mut items);

        let root = source.doc.catalog().cloned().unwrap_or_default();
        if single {
            for key in ["Lang", "ViewerPreferences", "PageLayout"] {
                if let Ok(v) = root.get(key.as_bytes()) {
                    let v = copier.value(v);
                    catalog.set(key, v);
                }
            }
            if let Some(info) = source
                .doc
                .trailer
                .get(b"Info")
                .ok()
                .and_then(|i| src.dict(i))
            {
                let info = copier.dict(info);
                let id = copier.out.add(Object::Dictionary(info));
                copier.out.doc.trailer.set("Info", Object::Reference(id));
            }
        }
        copier.finish();
        for v in [
            source.doc.version.clone(),
            src.field(&root, b"Version")
                .as_name()
                .map(|n| String::from_utf8_lossy(n).into_owned())
                .unwrap_or_default(),
        ] {
            if matches!(v.as_str(), "1.6" | "1.7" | "2.0") && v > version {
                version = v;
            }
        }
    }

    out.doc.version = version;
    out.doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => page_ids.len() as i64,
            "Kids" => page_ids.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>(),
        }),
    );
    catalog.set("Type", Object::Name(b"Catalog".to_vec()));
    catalog.set("Pages", Object::Reference(pages_id));
    if let Some(id) = out.write_outline(outline) {
        catalog.set("Outlines", Object::Reference(id));
    }
    if let Some(form) = fields.finish() {
        catalog.set("AcroForm", form);
    }
    if let Some(oc) = layers.finish() {
        catalog.set("OCProperties", oc);
    }
    if !attachments.is_empty() {
        // Name trees must be sorted by key, and keys must be unique.
        let mut seen = HashSet::new();
        for (name, _) in &mut attachments {
            while !seen.insert(name.clone()) {
                name.extend_from_slice(b" (2)");
            }
        }
        attachments.sort_by(|a, b| a.0.cmp(&b.0));
        let names: Vec<Object> = attachments
            .into_iter()
            .flat_map(|(k, v)| [Object::String(k, StringFormat::Hexadecimal), v])
            .collect();
        catalog.set(
            "Names",
            dictionary! { "EmbeddedFiles" => dictionary! { "Names" => names } },
        );
    }
    let catalog_id = out.add(Object::Dictionary(catalog));
    out.doc.trailer.set("Root", Object::Reference(catalog_id));
    let file_id = Object::String(
        uuid::Uuid::new_v4().as_bytes().to_vec(),
        StringFormat::Hexadecimal,
    );
    out.doc.trailer.set("ID", vec![file_id.clone(), file_id]);
    Ok(out.doc)
}

pub fn save(doc: &mut Document, target: &mut impl std::io::Write) -> Result<(), EngineError> {
    let options = SaveOptions::builder()
        .use_object_streams(true)
        .use_xref_streams(true)
        .build();
    doc.save_with_options(target, options)
        .map_err(|e| EngineError::Write(e.to_string()))
}

// ---------------------------------------------------------------------------------------------
// Reading the source

fn read_page_tree(doc: &Document) -> Result<(Vec<SourcePage>, HashSet<ObjectId>), EngineError> {
    const INHERITED: [&[u8]; 4] = [b"Resources", b"MediaBox", b"CropBox", b"Rotate"];
    let root = doc
        .catalog()
        .ok()
        .and_then(|c| c.get(b"Pages").ok())
        .and_then(|p| p.as_reference().ok())
        .ok_or(EngineError::Damaged)?;

    let mut pages: Vec<SourcePage> = Vec::new();
    let mut nodes = HashSet::new();
    let mut page_ids = HashSet::new();
    // Depth-first, in page order.
    let mut stack = vec![(root, Dictionary::new())];
    while let Some((id, inherited)) = stack.pop() {
        let Ok(dict) = doc.get_dictionary(id) else {
            continue;
        };
        let mut attrs = inherited;
        for key in INHERITED {
            if let Ok(v) = dict.get(key) {
                attrs.set(key, v.clone());
            }
        }
        match dict.get_deref(b"Kids", doc).and_then(Object::as_array) {
            Ok(kids) if !dict.has_type(b"Page") => {
                if !nodes.insert(id) {
                    continue; // a loop in the tree
                }
                for kid in kids.iter().rev() {
                    if let Ok(kid) = kid.as_reference() {
                        stack.push((kid, attrs.clone()));
                    }
                }
            }
            _ => {
                let mut page = dict.clone();
                for (key, v) in attrs.iter() {
                    page.set(key.clone(), v.clone());
                }
                // Tied to parts of the source document that are not copied.
                for key in [
                    &b"Parent"[..],
                    b"StructParents",
                    b"B",
                    b"AA",
                    b"PieceInfo",
                    b"Metadata",
                    b"Dur",
                    b"Trans",
                ] {
                    page.remove(key);
                }
                page_ids.insert(id);
                pages.push(SourcePage { id, dict: page });
            }
        }
    }
    if pages.is_empty() {
        return Err(EngineError::Damaged);
    }
    nodes.extend(page_ids);
    Ok((pages, nodes))
}

/// Walks a name tree, returning its entries.
fn read_name_tree(doc: &Document, root: &Object) -> Vec<(Vec<u8>, Object)> {
    let mut entries = Vec::new();
    let mut seen = HashSet::new();
    let mut stack = vec![root.clone()];
    while let Some(node) = stack.pop() {
        if let Object::Reference(id) = node
            && !seen.insert(id)
        {
            continue;
        }
        let Ok((_, Object::Dictionary(dict))) = doc.dereference(&node) else {
            continue;
        };
        if let Ok(names) = dict.get_deref(b"Names", doc).and_then(Object::as_array) {
            for pair in names.as_chunks::<2>().0 {
                if let Ok((_, Object::String(key, _))) = doc.dereference(&pair[0]) {
                    entries.push((key.clone(), pair[1].clone()));
                }
            }
        }
        if let Ok(kids) = dict.get_deref(b"Kids", doc).and_then(Object::as_array) {
            stack.extend(kids.iter().cloned());
        }
    }
    entries
}

fn read_named_dests(doc: &Document) -> HashMap<Vec<u8>, Object> {
    let mut dests = HashMap::new();
    let Ok(root) = doc.catalog() else {
        return dests;
    };
    if let Ok(old_style) = root.get_deref(b"Dests", doc).and_then(Object::as_dict) {
        dests.extend(old_style.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    if let Ok(names) = root.get_deref(b"Names", doc).and_then(Object::as_dict)
        && let Ok(tree) = names.get(b"Dests")
    {
        dests.extend(read_name_tree(doc, tree));
    }
    dests
}

fn real(v: f32) -> Object {
    Object::Real(f64::from(v))
}

fn number(o: &Object) -> Option<f32> {
    match o {
        Object::Integer(i) => Some(*i as f32),
        Object::Real(r) => Some(*r as f32),
        _ => None,
    }
}

/// PDF text string. ASCII stays readable, anything else becomes UTF-16.
fn text_string(s: &str) -> Object {
    let bytes = if s.is_ascii() {
        s.as_bytes().to_vec()
    } else {
        [0xFE, 0xFF]
            .into_iter()
            .chain(s.encode_utf16().flat_map(u16::to_be_bytes))
            .collect()
    };
    Object::String(bytes, StringFormat::Literal)
}

/// Appends ASCII text to a PDF text string in either encoding.
fn append_text(bytes: &mut Vec<u8>, suffix: &str) {
    if bytes.starts_with(&[0xFE, 0xFF]) {
        bytes.extend(suffix.encode_utf16().flat_map(u16::to_be_bytes));
    } else {
        bytes.extend_from_slice(suffix.as_bytes());
    }
}

struct OutlineItem {
    attrs: Dictionary,
    open: bool,
    children: Vec<OutlineItem>,
}

/// One source during one build: the parsed file plus this build's edits on top of it, all in
/// the source's object numbering.
struct Scope<'a> {
    source: &'a Source,
    edits: BTreeMap<ObjectId, Object>,
    next_id: u32,
    /// Kept pages: source id to output id.
    page_map: HashMap<ObjectId, ObjectId>,
    fits: HashMap<ObjectId, Fit>,
    /// Root form fields still in use.
    form_fields: Vec<ObjectId>,
}

impl<'a> Scope<'a> {
    fn new(source: &'a Source) -> Self {
        let top = source.doc.objects.keys().map(|id| id.0).max().unwrap_or(0);
        Self {
            source,
            edits: BTreeMap::new(),
            next_id: top.max(source.doc.max_id).saturating_add(1),
            page_map: HashMap::new(),
            fits: HashMap::new(),
            form_fields: Vec::new(),
        }
    }

    fn alloc(&mut self) -> ObjectId {
        self.next_id += 1;
        (self.next_id - 1, 0)
    }

    fn get(&self, id: ObjectId) -> Option<&Object> {
        self.edits
            .get(&id)
            .or_else(|| self.source.doc.objects.get(&id))
    }

    fn deref<'b>(&'b self, mut o: &'b Object) -> &'b Object {
        for _ in 0..16 {
            match o {
                Object::Reference(id) => o = self.get(*id).unwrap_or(&NULL),
                other => return other,
            }
        }
        &NULL
    }

    fn dict<'b>(&'b self, o: &'b Object) -> Option<&'b Dictionary> {
        match self.deref(o) {
            Object::Dictionary(d) => Some(d),
            Object::Stream(s) => Some(&s.dict),
            _ => None,
        }
    }

    fn field<'b>(&'b self, d: &'b Dictionary, key: &[u8]) -> &'b Object {
        d.get(key).map_or(&NULL, |o| self.deref(o))
    }

    fn numbers(&self, o: &Object) -> Option<Vec<f32>> {
        match self.deref(o) {
            Object::Array(a) => a.iter().map(|n| number(self.deref(n))).collect(),
            _ => None,
        }
    }

    /// Turns any destination (name, string, array, `{D: ...}`) into an explicit array whose first
    /// entry is a kept page. `None` if it points nowhere or at a page that was left out.
    fn resolve_dest(&self, dest: &Object) -> Option<Object> {
        let mut dest = self.deref(dest);
        for _ in 0..4 {
            dest = match dest {
                Object::Name(n) => self.deref(self.source.named_dests.get(n)?),
                Object::String(s, _) => self.deref(self.source.named_dests.get(s)?),
                Object::Dictionary(d) => self.field(d, b"D"),
                Object::Array(a) => {
                    let page = match a.first()? {
                        Object::Reference(id) => *id,
                        Object::Integer(i) => self.source.pages.get(usize::try_from(*i).ok()?)?.id,
                        _ => return None,
                    };
                    if !self.page_map.contains_key(&page) {
                        return None;
                    }
                    let mut a = a.clone();
                    a[0] = Object::Reference(page);
                    if let Some(fit) = self.fits.get(&page) {
                        fit.dest(&mut a);
                    }
                    return Some(Object::Array(a));
                }
                _ => return None,
            };
        }
        None
    }

    /// The page an item jumps to, or the action it runs instead.
    /// `Err(())` means it jumps to a page that is not in the output.
    fn resolve_target(&self, d: &Dictionary) -> Result<Option<(&'static str, Object)>, ()> {
        if let Ok(dest) = d.get(b"Dest") {
            return self.resolve_dest(dest).map(|d| Some(("Dest", d))).ok_or(());
        }
        let Ok(action) = d.get(b"A") else {
            return Ok(None);
        };
        let Some(a) = self.dict(action) else {
            return Ok(None);
        };
        match self.field(a, b"S").as_name() {
            Ok(b"GoTo") => {
                let dest = a.get(b"D").map_err(|_| ())?;
                self.resolve_dest(dest).map(|d| Some(("Dest", d))).ok_or(())
            }
            Ok(b"URI" | b"GoToR" | b"Named") => Ok(Some(("A", action.clone()))),
            _ => Err(()),
        }
    }

    fn prepare_annotations(
        &mut self,
        page: &mut Dictionary,
        page_id: ObjectId,
        repeat: bool,
        options: PlanOptions,
        kept_widgets: &mut HashSet<ObjectId>,
    ) {
        let Some(annots) = page.remove(b"Annots") else {
            return;
        };
        let Object::Array(annots) = self.deref(&annots).clone() else {
            return;
        };

        let mut kept: Vec<(ObjectId, Dictionary)> = Vec::new();
        let mut copies: HashMap<ObjectId, ObjectId> = HashMap::new();
        for annot in annots {
            let Object::Dictionary(dict) = self.deref(&annot) else {
                continue;
            };
            let mut dict = dict.clone();
            dict.remove(b"StructParent");
            if matches!(self.field(&dict, b"Subtype").as_name(), Ok(b"Link")) {
                if !options.keep_links {
                    continue;
                }
                let target = self.resolve_target(&dict);
                dict.remove(b"Dest");
                dict.remove(b"A");
                match target {
                    Ok(Some((key, value))) => dict.set(key, value),
                    _ => continue,
                }
            }
            let id = match annot {
                Object::Reference(id) if !repeat => id,
                Object::Reference(id) => {
                    let copy = self.alloc();
                    copies.insert(id, copy);
                    copy
                }
                _ => self.alloc(),
            };
            dict.set("P", Object::Reference(page_id));
            kept.push((id, dict));
        }

        let fit = self.fits.get(&page_id).copied();
        for (id, dict) in &mut kept {
            // On a repeated page, popups and replies point at the copies next to them.
            for (_, value) in dict.iter_mut() {
                if let Object::Reference(r) = value
                    && let Some(copy) = copies.get(r)
                {
                    *r = *copy;
                }
            }
            if let Some(fit) = fit {
                fit.annotation(self, dict);
            }
            if matches!(self.field(dict, b"Subtype").as_name(), Ok(b"Widget")) {
                kept_widgets.insert(*id);
                if repeat {
                    self.adopt_widget_copy(*id, dict);
                }
            }
        }
        page.set(
            "Annots",
            kept.iter()
                .map(|(id, _)| Object::Reference(*id))
                .collect::<Vec<_>>(),
        );
        for (id, dict) in kept {
            self.edits.insert(id, Object::Dictionary(dict));
        }
    }

    /// Registers the copy of a form widget made for a repeated page.
    fn adopt_widget_copy(&mut self, id: ObjectId, dict: &mut Dictionary) {
        if let Ok(Object::Reference(parent)) = dict.get(b"Parent").cloned() {
            // Another view of the same field: both copies share one value.
            if let Some(Object::Dictionary(field)) = self.get(parent) {
                let mut field = field.clone();
                let mut kids = match self.field(&field, b"Kids") {
                    Object::Array(k) => k.clone(),
                    _ => Vec::new(),
                };
                kids.push(Object::Reference(id));
                field.set("Kids", kids);
                self.edits.insert(parent, Object::Dictionary(field));
            }
        } else if let Ok(Object::String(name, _)) = dict.get_mut(b"T") {
            append_text(name, &format!("_{}", id.0));
            if matches!(dict.get(b"FT").and_then(Object::as_name), Ok(b"Sig")) {
                dict.remove(b"V");
            }
            self.form_fields.push(id);
        }
    }

    /// Drops form fields whose widgets are all on pages that were left out.
    fn prune_form(&mut self, kept_widgets: &HashSet<ObjectId>) {
        let roots: Vec<ObjectId> = self
            .form()
            .map(|form| match self.field(form, b"Fields") {
                Object::Array(a) => a.iter().filter_map(|f| f.as_reference().ok()).collect(),
                _ => Vec::new(),
            })
            .unwrap_or_default();
        let mut seen = HashSet::new();
        let mut kept: Vec<ObjectId> = Vec::new();
        for id in roots {
            if self.prune_field(id, kept_widgets, &mut seen, 0) {
                kept.push(id);
            }
        }
        kept.append(&mut self.form_fields);
        self.form_fields = kept;
    }

    fn prune_field(
        &mut self,
        id: ObjectId,
        kept: &HashSet<ObjectId>,
        seen: &mut HashSet<ObjectId>,
        depth: usize,
    ) -> bool {
        if depth > MAX_DEPTH || !seen.insert(id) {
            return false;
        }
        let Some(Object::Dictionary(dict)) = self.get(id) else {
            return false;
        };
        let mut dict = dict.clone();
        if matches!(self.field(&dict, b"FT").as_name(), Ok(b"Sig")) {
            dict.remove(b"V");
        }
        let alive = match self.field(&dict, b"Kids").clone() {
            Object::Array(kids) => {
                let kids: Vec<Object> = kids
                    .into_iter()
                    .filter(|k| {
                        k.as_reference()
                            .is_ok_and(|k| self.prune_field(k, kept, seen, depth + 1))
                    })
                    .collect();
                let any = !kids.is_empty();
                dict.set("Kids", kids);
                any
            }
            _ => kept.contains(&id),
        };
        if alive {
            self.edits.insert(id, Object::Dictionary(dict));
        }
        alive
    }

    fn form(&self) -> Option<&Dictionary> {
        self.dict(self.source.doc.catalog().ok()?.get(b"AcroForm").ok()?)
    }

    fn attachments(&self) -> Vec<(Vec<u8>, Object)> {
        let tree = self
            .source
            .doc
            .catalog()
            .ok()
            .and_then(|c| c.get(b"Names").ok())
            .and_then(|n| self.dict(n))
            .and_then(|n| n.get(b"EmbeddedFiles").ok());
        tree.map(|t| read_name_tree(&self.source.doc, t))
            .unwrap_or_default()
    }

    /// The bookmark tree, without entries that only lead to pages that were left out.
    fn outline(&self) -> Vec<OutlineItem> {
        let root = self
            .source
            .doc
            .catalog()
            .ok()
            .and_then(|c| c.get(b"Outlines").ok())
            .and_then(|o| self.dict(o));
        let mut seen = HashSet::new();
        root.map(|r| self.outline_level(r, &mut seen, 0))
            .unwrap_or_default()
    }

    fn outline_level(
        &self,
        parent: &Dictionary,
        seen: &mut HashSet<ObjectId>,
        depth: usize,
    ) -> Vec<OutlineItem> {
        let mut items = Vec::new();
        let mut next = parent.get(b"First").ok();
        while let Some(Object::Reference(id)) = next {
            if depth > MAX_DEPTH || !seen.insert(*id) {
                break;
            }
            let Some(Object::Dictionary(d)) = self.get(*id) else {
                break;
            };
            let children = self.outline_level(d, seen, depth + 1);
            let target = self.resolve_target(d).ok().flatten();
            if target.is_some() || !children.is_empty() {
                let mut attrs = Dictionary::new();
                for key in ["Title", "C", "F"] {
                    let value = self.field(d, key.as_bytes());
                    if !value.is_null() {
                        attrs.set(key, value.clone());
                    }
                }
                if let Some((key, value)) = target {
                    attrs.set(key, value);
                }
                items.push(OutlineItem {
                    attrs,
                    open: number(self.field(d, b"Count")).is_some_and(|c| c > 0.0),
                    children,
                });
            }
            next = d.get(b"Next").ok();
        }
        items
    }

    /// Scales a page onto A4. The old content becomes one form object, which keeps patterns and
    /// shadings lined up (they ignore scaling applied directly in the page's content).
    fn fit_page(&mut self, page: &mut Dictionary, fit: Fit) -> Result<(), EngineError> {
        let mut form = match page.get(b"Contents").map(|c| self.deref(c)) {
            Ok(Object::Stream(s)) => s.clone(),
            Ok(Object::Array(parts)) => {
                let mut all = Vec::new();
                for part in parts {
                    if let Object::Stream(s) = self.deref(part) {
                        let bytes = s
                            .get_plain_content()
                            .map_err(|e| EngineError::Write(e.to_string()))?;
                        all.extend_from_slice(&bytes);
                        all.push(b'\n');
                    }
                }
                let mut s = Stream::new(Dictionary::new(), all);
                let _ = s.compress();
                s
            }
            _ => Stream::new(Dictionary::new(), Vec::new()),
        };
        let [x0, y0, x1, y1] = fit.from;
        form.dict.set("Type", Object::Name(b"XObject".to_vec()));
        form.dict.set("Subtype", Object::Name(b"Form".to_vec()));
        form.dict.set("BBox", [x0, y0, x1, y1].map(real).to_vec());
        if let Some(resources) = page.remove(b"Resources") {
            form.dict.set("Resources", resources);
        }
        let form_id = self.alloc();
        self.edits.insert(form_id, Object::Stream(form));

        let content = format!(
            "q {:.6} 0 0 {:.6} {:.4} {:.4} cm /Page Do Q",
            fit.scale, fit.scale, fit.dx, fit.dy
        );
        let content_id = self.alloc();
        self.edits.insert(
            content_id,
            Object::Stream(Stream::new(Dictionary::new(), content.into_bytes())),
        );
        page.set("Contents", Object::Reference(content_id));
        page.set(
            "Resources",
            dictionary! { "XObject" => dictionary! { "Page" => Object::Reference(form_id) } },
        );
        let (w, h) = fit.size;
        page.set("MediaBox", [0.0, 0.0, w, h].map(real).to_vec());
        for key in ["CropBox", "BleedBox", "TrimBox", "ArtBox", "UserUnit"] {
            page.remove(key.as_bytes());
        }
        Ok(())
    }
}

/// How a page is scaled and centred onto A4.
#[derive(Clone, Copy, Debug)]
struct Fit {
    from: [f32; 4],
    scale: f32,
    dx: f32,
    dy: f32,
    size: (f32, f32),
}

impl Fit {
    /// `None` if the page already is A4 in either orientation.
    fn to_a4(src: &Scope, page: &Dictionary) -> Option<Self> {
        const A4: (f32, f32) = (595.276, 841.89);
        let rect = |key: &[u8]| -> Option<[f32; 4]> {
            let b: [f32; 4] = src.numbers(page.get(key).ok()?)?.try_into().ok()?;
            Some([
                b[0].min(b[2]),
                b[1].min(b[3]),
                b[0].max(b[2]),
                b[1].max(b[3]),
            ])
        };
        let media = rect(b"MediaBox").unwrap_or([0.0, 0.0, 612.0, 792.0]);
        let visible = rect(b"CropBox")
            .map(|c| {
                [
                    c[0].max(media[0]),
                    c[1].max(media[1]),
                    c[2].min(media[2]),
                    c[3].min(media[3]),
                ]
            })
            .filter(|c| c[2] > c[0] && c[3] > c[1])
            .unwrap_or(media);
        let (w, h) = (visible[2] - visible[0], visible[3] - visible[1]);
        if !(w > 0.0 && h > 0.0) {
            return None;
        }
        let size = if w > h { (A4.1, A4.0) } else { A4 };
        let unit = number(src.field(page, b"UserUnit")).unwrap_or(1.0);
        if (w * unit - size.0).abs() < 1.5 && (h * unit - size.1).abs() < 1.5 {
            return None;
        }
        let scale = (size.0 / w).min(size.1 / h);
        Some(Self {
            from: visible,
            scale,
            dx: (size.0 - w * scale) / 2.0 - visible[0] * scale,
            dy: (size.1 - h * scale) / 2.0 - visible[1] * scale,
            size,
        })
    }

    fn x(&self, o: &mut Object) {
        if let Some(v) = number(o) {
            *o = real(v * self.scale + self.dx);
        }
    }

    fn y(&self, o: &mut Object) {
        if let Some(v) = number(o) {
            *o = real(v * self.scale + self.dy);
        }
    }

    fn points(&self, points: &mut [Object]) {
        for pair in points.as_chunks_mut::<2>().0 {
            self.x(&mut pair[0]);
            self.y(&mut pair[1]);
        }
    }

    fn annotation(&self, src: &Scope, dict: &mut Dictionary) {
        for key in ["Rect", "QuadPoints", "Vertices", "L", "CL"] {
            if let Object::Array(mut a) = src.field(dict, key.as_bytes()).clone() {
                self.points(&mut a);
                dict.set(key, a);
            }
        }
        if let Object::Array(mut strokes) = src.field(dict, b"InkList").clone() {
            for stroke in &mut strokes {
                if let Object::Array(mut a) = src.deref(stroke).clone() {
                    self.points(&mut a);
                    *stroke = Object::Array(a);
                }
            }
            dict.set("InkList", strokes);
        }
    }

    fn dest(&self, dest: &mut [Object]) {
        let kind = dest
            .get(1)
            .and_then(|k| k.as_name().ok())
            .unwrap_or_default()
            .to_vec();
        match kind.as_slice() {
            b"XYZ" | b"FitR" => self.points(&mut dest[2..]),
            b"FitH" | b"FitBH" => dest.get_mut(2).into_iter().for_each(|t| self.y(t)),
            b"FitV" | b"FitBV" => dest.get_mut(2).into_iter().for_each(|l| self.x(l)),
            _ => {}
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Writing the output

struct Output {
    doc: Document,
}

impl Output {
    fn new() -> Self {
        Self {
            doc: Document::new(),
        }
    }

    fn alloc(&mut self) -> ObjectId {
        self.doc.max_id += 1;
        (self.doc.max_id, 0)
    }

    fn add(&mut self, o: Object) -> ObjectId {
        let id = self.alloc();
        self.doc.objects.insert(id, o);
        id
    }

    fn write_outline(&mut self, items: Vec<OutlineItem>) -> Option<ObjectId> {
        if items.is_empty() {
            return None;
        }
        let root = self.alloc();
        let (first, last, shown) = self.write_outline_level(items, root)?;
        self.doc.objects.insert(
            root,
            Object::Dictionary(dictionary! {
                "Type" => "Outlines",
                "First" => Object::Reference(first),
                "Last" => Object::Reference(last),
                "Count" => shown,
            }),
        );
        Some(root)
    }

    /// Returns the first and last id, and how many entries show when the level is open.
    fn write_outline_level(
        &mut self,
        items: Vec<OutlineItem>,
        parent: ObjectId,
    ) -> Option<(ObjectId, ObjectId, i64)> {
        let ids: Vec<ObjectId> = items.iter().map(|_| self.alloc()).collect();
        let mut shown = ids.len() as i64;
        for (i, item) in items.into_iter().enumerate() {
            let mut d = item.attrs;
            d.set("Parent", Object::Reference(parent));
            if i > 0 {
                d.set("Prev", Object::Reference(ids[i - 1]));
            }
            if let Some(next) = ids.get(i + 1) {
                d.set("Next", Object::Reference(*next));
            }
            if let Some((first, last, inner)) = self.write_outline_level(item.children, ids[i]) {
                d.set("First", Object::Reference(first));
                d.set("Last", Object::Reference(last));
                d.set("Count", if item.open { inner } else { -inner });
                if item.open {
                    shown += inner;
                }
            }
            self.doc.objects.insert(ids[i], Object::Dictionary(d));
        }
        Some((*ids.first()?, *ids.last()?, shown))
    }
}

/// Copies objects from a source into the output, following references and renumbering them.
struct Copier<'a, 'b> {
    src: &'a Scope<'a>,
    out: &'b mut Output,
    map: HashMap<ObjectId, ObjectId>,
    queue: VecDeque<ObjectId>,
}

impl<'a, 'b> Copier<'a, 'b> {
    fn new(src: &'a Scope<'a>, out: &'b mut Output) -> Self {
        Self {
            src,
            out,
            map: HashMap::new(),
            queue: VecDeque::new(),
        }
    }

    fn reference(&mut self, id: ObjectId) -> Object {
        if let Some(page) = self.src.page_map.get(&id) {
            return Object::Reference(*page);
        }
        if self.src.source.tree_ids.contains(&id) || self.src.get(id).is_none() {
            return Object::Null;
        }
        let new = *self.map.entry(id).or_insert_with(|| {
            self.queue.push_back(id);
            self.out.alloc()
        });
        Object::Reference(new)
    }

    fn value(&mut self, o: &Object) -> Object {
        match o {
            Object::Reference(id) => self.reference(*id),
            Object::Array(a) => Object::Array(a.iter().map(|v| self.value(v)).collect()),
            Object::Dictionary(d) => Object::Dictionary(self.dict(d)),
            Object::Stream(s) => {
                let mut copy = s.clone();
                copy.dict = self.dict(&s.dict);
                copy.dict.set("Length", copy.content.len() as i64);
                Object::Stream(copy)
            }
            other => other.clone(),
        }
    }

    fn dict(&mut self, d: &Dictionary) -> Dictionary {
        let mut copy = Dictionary::new();
        for (key, v) in d.iter() {
            let v = self.value(v);
            if !v.is_null() {
                copy.set(key.clone(), v);
            }
        }
        copy
    }

    fn outline_item(&mut self, item: OutlineItem) -> Option<OutlineItem> {
        Some(OutlineItem {
            attrs: self.dict(&item.attrs),
            open: item.open,
            children: item
                .children
                .into_iter()
                .filter_map(|c| self.outline_item(c))
                .collect(),
        })
    }

    /// Copies everything that was referenced along the way.
    fn finish(mut self) {
        while let Some(id) = self.queue.pop_front() {
            let src = self.src;
            let Some(object) = src.get(id) else { continue };
            let copy = self.value(object);
            self.out.doc.objects.insert(self.map[&id], copy);
        }
    }
}

/// Form fields gathered from every source.
#[derive(Default)]
struct FormOut {
    fields: Vec<Object>,
    names: HashSet<Vec<u8>>,
    resources: Dictionary,
    defaults: Dictionary,
    need_appearances: bool,
}

impl FormOut {
    fn add(&mut self, copier: &mut Copier, single: bool) {
        let src = copier.src;
        let Some(form) = src.form() else { return };
        if src.form_fields.is_empty() {
            return;
        }
        for &id in &src.form_fields {
            let Some(Object::Dictionary(field)) = src.get(id) else {
                continue;
            };
            let mut field = field.clone();
            // Two files with a field of the same name would otherwise share one value.
            if let Ok(Object::String(name, _)) = field.get_mut(b"T") {
                let original = name.clone();
                let mut n = 2;
                while !self.names.insert(name.clone()) {
                    *name = original.clone();
                    append_text(name, &format!("_{n}"));
                    n += 1;
                }
            }
            if !single {
                for key in ["DA", "Q"] {
                    if !field.has(key.as_bytes())
                        && let Ok(v) = form.get(key.as_bytes())
                    {
                        field.set(key, v.clone());
                    }
                }
            }
            let Object::Reference(new) = copier.reference(id) else {
                continue;
            };
            // Copied here because its name may have changed; the queue must not redo it.
            copier.queue.retain(|q| *q != id);
            let field = copier.dict(&field);
            copier
                .out
                .doc
                .objects
                .insert(new, Object::Dictionary(field));
            self.fields.push(Object::Reference(new));
        }
        self.need_appearances |=
            matches!(src.field(form, b"NeedAppearances"), Object::Boolean(true));
        if single {
            for key in ["DA", "Q", "CO"] {
                if let Ok(v) = form.get(key.as_bytes()) {
                    let v = copier.value(v);
                    self.defaults.set(key, v);
                }
            }
        }
        if let Object::Dictionary(dr) = src.field(form, b"DR") {
            for (category, entries) in dr.iter() {
                let Object::Dictionary(entries) = copier.src.deref(entries) else {
                    continue;
                };
                let entries = copier.dict(entries);
                match self.resources.get_mut(category) {
                    Ok(Object::Dictionary(existing)) => {
                        for (name, v) in entries.iter() {
                            if !existing.has(name) {
                                existing.set(name.clone(), v.clone());
                            }
                        }
                    }
                    _ => self.resources.set(category.clone(), entries),
                }
            }
        }
    }

    fn finish(self) -> Option<Object> {
        if self.fields.is_empty() {
            return None;
        }
        let mut form = self.defaults;
        form.set("Fields", self.fields);
        if !self.resources.is_empty() {
            form.set("DR", self.resources);
        }
        if self.need_appearances {
            form.set("NeedAppearances", true);
        }
        Some(Object::Dictionary(form))
    }
}

/// Optional content (layers). Dropping it would make hidden layers visible.
#[derive(Default)]
struct Layers {
    whole: Option<Object>,
    groups: Vec<Object>,
    off: Vec<Object>,
    order: Vec<Object>,
}

impl Layers {
    fn add(&mut self, copier: &mut Copier, single: bool) {
        let src = copier.src;
        let Some(props) = src
            .source
            .doc
            .catalog()
            .ok()
            .and_then(|c| c.get(b"OCProperties").ok())
            .and_then(|p| src.dict(p))
        else {
            return;
        };
        if single {
            self.whole = Some(Object::Dictionary(copier.dict(props)));
            return;
        }
        let list = |d: &Dictionary, key: &[u8]| match src.field(d, key) {
            Object::Array(a) => a.clone(),
            _ => Vec::new(),
        };
        let empty = Dictionary::new();
        let config = match src.field(props, b"D") {
            Object::Dictionary(d) => d,
            _ => &empty,
        };
        let groups = list(props, b"OCGs");
        let off = if matches!(src.field(config, b"BaseState").as_name(), Ok(b"OFF")) {
            let on = list(config, b"ON");
            groups.iter().filter(|g| !on.contains(g)).cloned().collect()
        } else {
            list(config, b"OFF")
        };
        for (from, to) in [
            (groups, &mut self.groups),
            (off, &mut self.off),
            (list(config, b"Order"), &mut self.order),
        ] {
            to.extend(
                from.iter()
                    .map(|o| copier.value(o))
                    .filter(|o| !o.is_null()),
            );
        }
    }

    fn finish(self) -> Option<Object> {
        if self.whole.is_some() || self.groups.is_empty() {
            return self.whole;
        }
        Some(Object::Dictionary(dictionary! {
            "OCGs" => self.groups,
            "D" => dictionary! { "OFF" => self.off, "Order" => self.order },
        }))
    }
}

#[cfg(test)]
mod tests;
