//! Where the links of a page are. Pages are shown as pictures, so the UI lays areas over them.

use pdfium_render::prelude::*;
use serde::Serialize;

use super::error::EngineError;

/// More than any real page has. Keeps a hostile file from filling the window with elements.
const MAX_LINKS: usize = 2000;
const MAX_ADDRESS: usize = 4096;
/// Positions are asked for in whole pixels, so a page is measured larger than it is.
const FINE: f32 = 10.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageLink {
    /// Left, top, width and height as parts of the page, from 0 to 1, as the page is seen.
    pub area: [f32; 4],
    /// A web or mail address.
    pub address: Option<String>,
    /// A page of the same document, 0-based.
    pub page: Option<u32>,
}

/// The links that the file has, and addresses that are only written in the text.
pub fn of_page(doc: &PdfDocument, index: u32) -> Result<Vec<PageLink>, EngineError> {
    let page = i32::try_from(index)
        .ok()
        .and_then(|i| doc.pages().get(i).ok())
        .ok_or(EngineError::PageOutOfRange(index.saturating_add(1)))?;
    let (w, h) = (page.width().value * FINE, page.height().value * FINE);
    if !(w >= 1.0 && h >= 1.0) {
        return Ok(Vec::new());
    }
    let config = PdfRenderConfig::new().set_fixed_size(w as i32, h as i32);
    let area = |r: PdfRect| -> Option<[f32; 4]> {
        let (x1, y1) = page.points_to_pixels(r.left(), r.top(), &config).ok()?;
        let (x2, y2) = page.points_to_pixels(r.right(), r.bottom(), &config).ok()?;
        let part = |a: i32, b: i32, size: f32| {
            let from = (a.min(b) as f32 / size).clamp(0.0, 1.0);
            let to = (a.max(b) as f32 / size).clamp(0.0, 1.0);
            (from, to - from)
        };
        let ((left, width), (top, height)) = (part(x1, x2, w), part(y1, y2, h));
        (width > 0.0 && height > 0.0).then_some([left, top, width, height])
    };

    let mut found: Vec<PageLink> = Vec::new();
    for link in (0..MAX_LINKS).map_while(|i| page.links().get(i).ok()) {
        let Some(area) = link.rect().ok().and_then(area) else {
            continue;
        };
        let address = match link.action() {
            Some(PdfAction::Uri(uri)) => uri.uri().ok().and_then(|a| web_address(&a)),
            _ => None,
        };
        let target = match (&address, link.destination()) {
            (None, Some(to)) => to.page_index().ok().and_then(|i| u32::try_from(i).ok()),
            _ => None,
        };
        let link = PageLink {
            area,
            address,
            page: target,
        };
        // PDFium counts every annotation, and gives the next link again for one that is none.
        if (link.address.is_some() || link.page.is_some()) && !found.contains(&link) {
            found.push(link);
        }
    }
    for (address, bounds) in written(&page) {
        let Some(area) = area(bounds) else { continue };
        let (x, y) = (area[0] + area[2] / 2.0, area[1] + area[3] / 2.0);
        let covered = found.iter().any(|l| {
            let [left, top, width, height] = l.area;
            (left..=left + width).contains(&x) && (top..=top + height).contains(&y)
        });
        if !covered && found.len() < MAX_LINKS {
            found.push(PageLink {
                area,
                address: Some(address),
                page: None,
            });
        }
    }
    Ok(found)
}

/// Addresses in the text of the page, with the room they take.
fn written(page: &PdfPage) -> Vec<(String, PdfRect)> {
    let Ok(text) = page.text() else {
        return Vec::new();
    };
    let all = text.all().to_lowercase();
    if !["http", "www.", "@"].iter().any(|sign| all.contains(sign)) {
        return Vec::new();
    }
    let chars = text.chars();
    let letters: Vec<_> = chars.iter().collect();
    let plain: Vec<char> = letters
        .iter()
        .map(|c| c.unicode_char().unwrap_or(' '))
        .collect();
    addresses(&plain)
        .into_iter()
        .filter_map(|(from, to, address)| {
            let room = letters[from..to]
                .iter()
                .filter_map(|c| c.loose_bounds().ok())
                .reduce(|a, b| {
                    PdfRect::new(
                        a.bottom().min(b.bottom()),
                        a.left().min(b.left()),
                        a.top().max(b.top()),
                        a.right().max(b.right()),
                    )
                })?;
            Some((address, room))
        })
        .collect()
}

/// Start, end and full address of everything in a text that is clearly an address.
fn addresses(text: &[char]) -> Vec<(usize, usize, String)> {
    let ends = |c: &char| c.is_whitespace() || c.is_control() || "<>\"“”«»|".contains(*c);
    let mut found = Vec::new();
    let mut at = 0;
    while at < text.len() {
        let end = text[at..]
            .iter()
            .position(ends)
            .map_or(text.len(), |n| at + n);
        if let Some((from, to, address)) = address_in(&text[at..end]) {
            found.push((at + from, at + to, address));
        }
        at = end + 1;
    }
    found
}

/// The address in one word, without the brackets and punctuation around it.
fn address_in(word: &[char]) -> Option<(usize, usize, String)> {
    let starts = |at: usize, sign: &str| {
        let mut rest = word[at..].iter();
        sign.chars()
            .all(|s| rest.next().is_some_and(|c| c.eq_ignore_ascii_case(&s)))
    };
    let web = (0..word.len()).find(|&at| {
        let fresh = at == 0 || !word[at - 1].is_alphanumeric();
        fresh
            && ["https://", "http://", "www."]
                .iter()
                .any(|s| starts(at, s))
    });
    let from = web.or_else(|| {
        word.contains(&'@')
            .then(|| word.iter().position(|c| c.is_alphanumeric()))?
    })?;
    let mut to = word.len();
    while to > from {
        let last = word[to - 1];
        let count = |c: char| word[from..to].iter().filter(|x| **x == c).count();
        let loose = match last {
            ')' => count(')') > count('('),
            ']' => count(']') > count('['),
            '}' => count('}') > count('{'),
            c => ".,;:!?'’*".contains(c),
        };
        if !loose {
            break;
        }
        to -= 1;
    }
    let found: String = word[from..to].iter().collect();
    let full = if web.is_none() {
        let (name, host) = found.split_once('@')?;
        let fine = |s: &str, more: &str| {
            !s.is_empty()
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || more.contains(c))
        };
        let last = host.rsplit_once('.')?.1;
        let is_mail = fine(name, "._%+-")
            && fine(host, ".-")
            && last.len() > 1
            && last.chars().all(|c| c.is_ascii_alphabetic());
        is_mail.then(|| format!("mailto:{found}"))?
    } else if starts(from, "www.") {
        format!("https://{found}")
    } else {
        found
    };
    web_address(&full)
        .filter(|a| a.starts_with("mailto:") || a.contains('.'))
        .map(|a| (from, to, a))
}

/// The address as a browser reads it, if it is one that may be opened: a web page or a mail.
pub fn web_address(address: &str) -> Option<String> {
    let url = tauri::Url::parse(address.trim()).ok()?;
    let allowed = match url.scheme() {
        "http" | "https" => url.host_str().is_some_and(|h| !h.is_empty()),
        "mailto" => !url.path().is_empty(),
        _ => false,
    };
    (allowed && url.as_str().len() <= MAX_ADDRESS).then(|| url.into())
}

#[cfg(test)]
mod tests {
    use super::super::tests::{block_on, engine, fixture};
    use super::*;

    fn links(name: &str, page: u32) -> Vec<PageLink> {
        block_on(async {
            let pdf = engine().open(fixture(name)).await.unwrap();
            let links = engine().page_links(&pdf.doc_id, page).await.unwrap();
            engine().close(&pdf.doc_id).await.unwrap();
            links
        })
    }

    fn near(a: [f32; 4], b: [f32; 4]) -> bool {
        a.iter().zip(b).all(|(a, b)| (a - b).abs() < 0.002)
    }

    #[test]
    fn finds_links_where_they_are_seen() {
        let (w, h) = (595.0, 842.0);
        let upright = links("forms.pdf", 2);
        assert_eq!(upright.len(), 1, "a form field is no link: {upright:?}");
        assert_eq!((upright[0].page, &upright[0].address), (Some(2), &None));
        let seen = [56.0 / w, 122.0 / h, 100.0 / w, 20.0 / h];
        assert!(near(upright[0].area, seen), "{upright:?}");

        // Turned to the right: the left edge of the paper is now on top.
        let turned = links("forms.pdf", 0);
        assert_eq!(turned.len(), 2);
        assert_eq!(turned[0].page, Some(3));
        assert_eq!(turned[1].address.as_deref(), Some("https://example.com/"));
        let seen = [660.0 / h, 56.0 / w, 20.0 / h, 100.0 / w];
        assert!(near(turned[1].area, seen), "{turned:?}");
        assert!(links("text-12p.pdf", 0).is_empty());
    }

    #[test]
    fn finds_addresses_in_the_text() {
        let found = links("links.pdf", 0);
        let addresses: Vec<_> = found.iter().filter_map(|l| l.address.as_deref()).collect();
        assert_eq!(
            addresses,
            [
                "https://example.com/covered",
                "https://example.com/plain?a=1",
                "https://www.example.org/",
                "mailto:hello@example.com",
            ],
            "the file link is left out, the covered address comes once"
        );
        // "See " stands before the second one, on the line 700 points above the bottom.
        let [left, top, width, height] = found[1].area;
        assert!(left > 56.0 / 595.0 && left < 0.15 && width > 0.2 && height < 0.03);
        assert!((top..top + height).contains(&((842.0 - 703.0) / 842.0)));
    }

    #[test]
    fn reads_addresses_without_what_is_around_them() {
        let read = |text: &str| {
            let text: Vec<char> = text.chars().collect();
            addresses(&text)
                .into_iter()
                .map(|(from, to, a)| (text[from..to].iter().collect(), a))
                .collect::<Vec<(String, String)>>()
        };
        let one = |text: &str, part: &str, address: &str| {
            assert_eq!(read(text), [(part.to_owned(), address.to_owned())]);
        };
        one(
            "(see https://a.com/x).",
            "https://a.com/x",
            "https://a.com/x",
        );
        one("HTTP://A.com, and", "HTTP://A.com", "http://a.com/");
        one(
            "https://a.com/b_(c)",
            "https://a.com/b_(c)",
            "https://a.com/b_(c)",
        );
        one("web:www.a.com!", "www.a.com", "https://www.a.com/");
        one(
            "<me.too@a.co.uk>;",
            "me.too@a.co.uk",
            "mailto:me.too@a.co.uk",
        );
        for none in [
            "@name",
            "a@b",
            "http://",
            "www.",
            "awww.nice",
            "1@2.3",
            "x @ y.com",
            "",
        ] {
            assert!(read(none).is_empty(), "{none}");
        }
    }

    #[test]
    fn only_web_and_mail_may_open() {
        for bad in [
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "ms-settings:about",
            "\\\\server\\share",
            "C:\\a.exe",
            "mailto:",
            "https://",
            "other.pdf",
            "",
        ] {
            assert_eq!(web_address(bad), None, "{bad}");
        }
        assert_eq!(
            web_address("https://exаmple.com").as_deref(),
            Some("https://xn--exmple-4nf.com/"),
            "a Cyrillic letter that looks like an a is shown for what it is"
        );
        assert_eq!(
            web_address(&format!("https://a.com/{}", "x".repeat(5000))),
            None
        );
    }
}
