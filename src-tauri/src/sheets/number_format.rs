//! Shows numbers and dates the way the spreadsheet does, from Excel format codes such as
//! `#,##0.00`, `0%` or `d-mmm-yy`. Covers what is common. Anything else is shown as a plain number.

/// Year, month, day, hour, minute, second, millisecond.
pub type DateParts = (u16, u8, u8, u8, u8, u8, u16);

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const DAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

/// A number without a format: no rounding noise such as 0.30000000000000004.
pub fn general(value: f64) -> String {
    if value == 0.0 {
        return "0".into();
    }
    let size = value.abs();
    if !(1e-9..1e15).contains(&size) {
        let text = format!("{value:.5E}");
        let (digits, exponent) = text.split_once('E').unwrap_or((&text, "0"));
        let digits = digits.trim_end_matches('0').trim_end_matches('.');
        return format!("{digits}E{exponent}");
    }
    // 15 significant digits, which is what Excel keeps.
    let decimals = (14 - size.log10().floor() as i32).clamp(0, 20) as usize;
    let text = format!("{value:.decimals$}");
    if text.contains('.') {
        text.trim_end_matches('0').trim_end_matches('.').to_string()
    } else {
        text
    }
}

#[derive(Debug, PartialEq)]
enum Piece {
    /// Text to show as it is.
    Text(String),
    /// A character with a meaning.
    Code(char),
    /// `[h]`, `[mm]`, `[ss]`: time that runs past 24 hours or 60 minutes.
    Elapsed(char),
}

/// Splits a format into its `;` sections, with quotes and escapes resolved.
fn sections(code: &str) -> Vec<Vec<Piece>> {
    let mut all = vec![Vec::new()];
    let mut chars = code.chars();
    while let Some(c) = chars.next() {
        let piece = match c {
            ';' => {
                all.push(Vec::new());
                continue;
            }
            '"' => Piece::Text(chars.by_ref().take_while(|c| *c != '"').collect()),
            '\\' => match chars.next() {
                Some(next) => Piece::Text(next.into()),
                None => continue,
            },
            // `_x` leaves room for a character, `*x` fills the cell with it.
            '_' => {
                chars.next();
                continue;
            }
            '*' => {
                chars.next();
                continue;
            }
            '[' => {
                let inside: String = chars.by_ref().take_while(|c| *c != ']').collect();
                if let Some(currency) = inside.strip_prefix('$') {
                    Piece::Text(currency.split('-').next().unwrap_or_default().into())
                } else {
                    match inside.to_ascii_lowercase().chars().next() {
                        Some(unit @ ('h' | 'm' | 's'))
                            if inside.chars().all(|c| c.eq_ignore_ascii_case(&unit)) =>
                        {
                            Piece::Elapsed(unit)
                        }
                        // Colours and conditions.
                        _ => continue,
                    }
                }
            }
            c => Piece::Code(c),
        };
        if let Some(section) = all.last_mut() {
            section.push(piece);
        }
    }
    all
}

fn is_general(section: &[Piece]) -> bool {
    let text: String = section
        .iter()
        .filter_map(|p| match p {
            Piece::Code(c) => Some(*c),
            _ => None,
        })
        .collect();
    text.eq_ignore_ascii_case("general") || text == "@"
}

fn group_thousands(digits: &str) -> String {
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

pub fn number(value: f64, code: &str) -> String {
    if !value.is_finite() {
        return value.to_string();
    }
    let sections = sections(code);
    // positive ; negative ; zero
    let (section, signed) = match sections.len() {
        0 => return general(value),
        1 => (&sections[0], true),
        _ if value < 0.0 => (&sections[1], false),
        n if n > 2 && value == 0.0 => (&sections[2], true),
        _ => (&sections[0], true),
    };
    if is_general(section) {
        return general(value);
    }
    let has = |wanted: char| section.contains(&Piece::Code(wanted));
    // Fractions and scientific notation
    if has('/') || has('E') || has('e') {
        return general(value);
    }

    let placeholder = |p: &Piece| matches!(p, Piece::Code('0' | '#' | '?'));
    let Some(first) = section.iter().position(placeholder) else {
        // Only text, such as "-" for zero.
        let text: String = section
            .iter()
            .map(|p| match p {
                Piece::Text(t) => t.clone(),
                Piece::Code(c) => c.to_string(),
                Piece::Elapsed(_) => String::new(),
            })
            .collect();
        return text.trim().to_string();
    };
    let last = section.iter().rposition(placeholder).unwrap_or(first);
    let point = section[first.saturating_sub(1)..=last]
        .iter()
        .position(|p| *p == Piece::Code('.'))
        .map(|i| i + first.saturating_sub(1));

    let (mut least, mut most, mut whole) = (0_usize, 0_usize, 0_usize);
    for (i, piece) in section.iter().enumerate() {
        let Piece::Code(c @ ('0' | '#' | '?')) = piece else {
            continue;
        };
        if point.is_some_and(|p| i > p) {
            most += 1;
            if *c == '0' {
                least = most;
            }
        } else if *c == '0' {
            whole += 1;
        }
    }
    let thousands = section[first..point.unwrap_or(last).max(first)].contains(&Piece::Code(','));
    let scale = section[last + 1..]
        .iter()
        .take_while(|p| **p == Piece::Code(','))
        .count();
    let percent = section.iter().filter(|p| **p == Piece::Code('%')).count();
    let shown = value.abs() * 100_f64.powi(percent as i32) / 1000_f64.powi(scale as i32);

    let most = most.min(20);
    let text = format!("{shown:.most$}");
    let (digits, decimals) = text.split_once('.').unwrap_or((&text, ""));
    let mut decimals = decimals.to_string();
    while decimals.len() > least && decimals.ends_with('0') {
        decimals.pop();
    }
    let digits = if whole == 0 && digits == "0" {
        ""
    } else {
        digits
    };
    let mut result = format!("{digits:0>whole$}");
    if thousands {
        result = group_thousands(&result);
    }
    if !decimals.is_empty() {
        result.push('.');
        result.push_str(&decimals);
    }

    // Rounded to zero: no minus sign.
    let nothing = !text.contains(|c: char| ('1'..='9').contains(&c));
    let mut out = String::new();
    if signed && value < 0.0 && !nothing {
        out.push('-');
    }
    let mut written = false;
    for (i, piece) in section.iter().enumerate() {
        if i >= first.min(point.unwrap_or(first)) && i <= last {
            if !written {
                out.push_str(&result);
                written = true;
            }
            continue;
        }
        match piece {
            Piece::Text(t) => out.push_str(t),
            Piece::Code(',') => {}
            Piece::Code(c) => out.push(*c),
            Piece::Elapsed(_) => {}
        }
    }
    out.trim().to_string()
}

/// Day of the week, 0 = Sunday (Sakamoto).
fn weekday(year: u16, month: u8, day: u8) -> usize {
    const SHIFT: [i32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let month = usize::from(month.clamp(1, 12));
    let year = i32::from(year) - i32::from(month < 3);
    let sum = year + year / 4 - year / 100 + year / 400 + SHIFT[month - 1] + i32::from(day);
    usize::try_from(sum.rem_euclid(7)).unwrap_or(0)
}

/// Without a usable format: 2026-12-16, or with the time when there is one.
pub fn plain_date((y, mo, d, h, mi, s, _): DateParts) -> String {
    match (h, mi, s) {
        (0, 0, 0) => format!("{y:04}-{mo:02}-{d:02}"),
        _ if y < 1900 => format!("{h:02}:{mi:02}:{s:02}"),
        (_, _, 0) => format!("{y:04}-{mo:02}-{d:02} {h:02}:{mi:02}"),
        _ => format!("{y:04}-{mo:02}-{d:02} {h:02}:{mi:02}:{s:02}"),
    }
}

/// `days` is the raw value, for times that run past 24 hours.
pub fn date(parts: DateParts, days: f64, code: &str) -> String {
    // Excel shows these two in the order of the computer's region. This order cannot be misread.
    match code {
        "" | "General" | "mm-dd-yy" => return plain_date(parts),
        "m/d/yy h:mm" => return plain_date(parts),
        _ => {}
    }
    let (year, month, day, hour, minute, second, _) = parts;
    let sections = sections(code);
    let section = &sections[0];
    // Runs of the same letter: `yyyy`, `mmm`.
    let mut runs: Vec<(char, usize)> = Vec::new();
    let mut texts: Vec<Option<String>> = Vec::new();
    for piece in section {
        match piece {
            Piece::Code(c) if c.is_ascii_alphabetic() => {
                let c = c.to_ascii_lowercase();
                match (runs.last_mut(), texts.last()) {
                    (Some((last, n)), Some(None)) if *last == c => *n += 1,
                    _ => {
                        runs.push((c, 1));
                        texts.push(None);
                    }
                }
            }
            Piece::Code(c) => {
                runs.push((' ', 0));
                texts.push(Some(c.to_string()));
            }
            Piece::Text(t) => {
                runs.push((' ', 0));
                texts.push(Some(t.clone()));
            }
            Piece::Elapsed(unit) => {
                runs.push((unit.to_ascii_uppercase(), 1));
                texts.push(None);
            }
        }
    }
    let half_day = runs.windows(3).any(|w| w[0].0 == 'a' && w[2].0 == 'p')
        || runs.windows(4).any(|w| w[0].0 == 'a' && w[1].0 == 'm');
    let letters: Vec<usize> = (0..runs.len()).filter(|i| texts[*i].is_none()).collect();
    let near = |i: usize, step: i32, wanted: &[char]| {
        letters
            .iter()
            .position(|l| *l == i)
            .and_then(|at| at.checked_add_signed(step as isize))
            .and_then(|at| letters.get(at))
            .is_some_and(|l| wanted.contains(&runs[*l].0))
    };

    let mut out = String::new();
    let mut skip_to = 0;
    for (i, (letter, n)) in runs.iter().enumerate() {
        if i < skip_to {
            continue;
        }
        if let Some(text) = &texts[i] {
            out.push_str(text);
            continue;
        }
        let two = |v: u8| {
            if *n >= 2 {
                format!("{v:02}")
            } else {
                v.to_string()
            }
        };
        match letter {
            'y' if *n <= 2 => out.push_str(&format!("{:02}", year % 100)),
            'y' => out.push_str(&format!("{year:04}")),
            // Minutes stand after hours or before seconds. Otherwise it is the month.
            'm' if *n <= 2 && (near(i, -1, &['h', 'H']) || near(i, 1, &['s', 'S'])) => {
                out.push_str(&two(minute));
            }
            'm' => {
                let name = MONTHS[usize::from(month.clamp(1, 12)) - 1];
                match n {
                    1 | 2 => out.push_str(&two(month)),
                    3 => out.push_str(&name[..3]),
                    5 => out.push_str(&name[..1]),
                    _ => out.push_str(name),
                }
            }
            'd' => {
                let name = DAYS[weekday(year, month, day)];
                match n {
                    1 | 2 => out.push_str(&two(day)),
                    3 => out.push_str(&name[..3]),
                    _ => out.push_str(name),
                }
            }
            'h' => out.push_str(&two(if half_day { (hour + 11) % 12 + 1 } else { hour })),
            's' => out.push_str(&two(second)),
            'a' if half_day => {
                out.push_str(if hour < 12 { "AM" } else { "PM" });
                // Past the rest of "AM/PM" or "A/P".
                while skip_to <= i || runs.get(skip_to).is_some_and(|r| matches!(r.0, 'm' | 'p')) {
                    skip_to = skip_to.max(i) + 1;
                    if texts
                        .get(skip_to)
                        .is_some_and(|t| t.as_deref() == Some("/"))
                    {
                        skip_to += 1;
                    }
                }
            }
            'H' => out.push_str(&((days * 24.0 + 1e-6).floor() as i64).to_string()),
            'M' => out.push_str(&((days * 1440.0 + 1e-6).floor() as i64).to_string()),
            'S' => out.push_str(&((days * 86400.0 + 1e-3).floor() as i64).to_string()),
            // A letter this does not know.
            _ => return plain_date(parts),
        }
    }
    out.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_numbers_have_no_noise() {
        assert_eq!(general(0.1 + 0.2), "0.3");
        assert_eq!(general(1234567.0), "1234567");
        assert_eq!(general(-2.50), "-2.5");
        assert_eq!(general(1e20), "1E20");
        assert_eq!(general(0.0), "0");
    }

    #[test]
    fn numbers_follow_their_format() {
        for (value, code, shown) in [
            (1234.5, "#,##0.00", "1,234.50"),
            (1234567.0, "#,##0", "1,234,567"),
            (-1234.5, "#,##0.00", "-1,234.50"),
            (0.256, "0%", "26%"),
            (0.256, "0.00%", "25.60%"),
            (-5.0, "#,##0 ;(#,##0)", "(5)"),
            (5.0, "#,##0 ;(#,##0)", "5"),
            (1200.0, "[$€-407] #,##0.00", "€ 1,200.00"),
            (1200.0, "\"LKR \"#,##0", "LKR 1,200"),
            (99.9, "\\$0.00", "$99.90"),
            (
                0.0,
                "_(* #,##0.00_);_(* (#,##0.00);_(* \"-\"??_);_(@_)",
                "-",
            ),
            (
                -3.5,
                "_($* #,##0.00_);_($* (#,##0.00);_($* \"-\"??_);_(@_)",
                "$(3.50)",
            ),
            (7.0, "000", "007"),
            (0.5, "#.##", ".5"),
            (2_500_000.0, "0.0,,\"M\"", "2.5M"),
            (-0.001, "0.00", "0.00"),
            (12.5, "General", "12.5"),
            (12.5, "0.00E+00", "12.5"),
            (3.0, "0 \"pcs\"", "3 pcs"),
        ] {
            assert_eq!(number(value, code), shown, "{value} as {code}");
        }
    }

    #[test]
    fn dates_follow_their_format() {
        let at = (2026, 12, 16, 15, 4, 9, 0);
        for (code, shown) in [
            ("mm-dd-yy", "2026-12-16 15:04:09"),
            ("d-mmm-yy", "16-Dec-26"),
            ("yyyy-mm-dd", "2026-12-16"),
            ("dd/mm/yyyy hh:mm", "16/12/2026 15:04"),
            ("h:mm AM/PM", "3:04 PM"),
            ("h:mm:ss", "15:04:09"),
            ("mm:ss", "04:09"),
            ("dddd, mmmm d", "Wednesday, December 16"),
            ("[$-409]d mmm yyyy;@", "16 Dec 2026"),
        ] {
            assert_eq!(date(at, 0.0, code), shown, "{code}");
        }
        assert_eq!(
            date((1900, 1, 1, 3, 30, 0, 0), 1.145_833_333_3, "[h]:mm:ss"),
            "27:30:00"
        );
        assert_eq!(
            date((2026, 1, 5, 0, 0, 0, 0), 0.0, "mm-dd-yy"),
            "2026-01-05"
        );
    }

    #[test]
    fn broken_formats_do_not_crash() {
        for code in [
            "",
            ";",
            ";;;",
            "\"",
            "\\",
            "[",
            "_",
            "*",
            "0.",
            ".0",
            ",",
            "%",
            "a/p",
            "yyyyyyyyy",
            "[h",
            "é0é",
            "@",
            "AM/PM",
            "a",
            "#,",
            "0.0.0",
        ] {
            for value in [0.0, -1.5, 1e300, 1e-300, f64::NAN] {
                number(value, code);
            }
            date((0, 0, 0, 0, 0, 0, 0), 0.0, code);
        }
    }
}
