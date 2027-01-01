use mishu_inquiry::{begin, Authority, Decision, Directory, Target};
use std::io::{self, BufRead, Read};

fn main() {
    let stdin = io::stdin();
    let mut input = stdin.lock();
    loop {
        let mut bytes = Vec::new();
        let Ok(count) = (&mut input).take(8194).read_until(b'\n', &mut bytes) else {
            break;
        };
        if count == 0 {
            break;
        }
        if bytes.last() == Some(&b'\n') {
            bytes.pop();
        }
        if bytes.len() > 8192 {
            println!("error");
            break;
        }
        let Ok(line) = String::from_utf8(bytes) else {
            println!("error");
            break;
        };
        let p: Vec<_> = line.split('\t').collect();
        if p == ["hello"] {
            println!(
                "mishu-rules\t1\t{}\tinquiry",
                if cfg!(feature = "new-questions") {
                    "0.2.0"
                } else {
                    "0.1.0"
                }
            );
            continue;
        }
        if p.len() < 11
            || p[0] != "query"
            || (p.len() - 8) % 3 != 0
            || p[1..7].iter().any(|v| *v != "0" && *v != "1")
        {
            println!("error");
            continue;
        }
        let mut targets = Vec::new();
        for row in p[8..].chunks_exact(3) {
            if row[0].is_empty() || (row[2] != "0" && row[2] != "1") {
                targets.clear();
                break;
            }
            targets.push(Target {
                id: row[0],
                title: row[1],
                selected: row[2] == "1",
            });
        }
        if targets.is_empty() {
            println!("error");
            continue;
        }
        let authority = Authority {
            authenticated: p[1] == "1",
            enabled: p[2] == "1",
            trusted_source: p[3] == "1",
            selected: p[4] == "1",
            binding_matches: p[5] == "1",
            epoch_matches: p[6] == "1",
        };
        let question = if cfg!(feature = "new-questions") && p[7].ends_with("进展呢") {
            p[7].strip_suffix('呢').unwrap_or(p[7])
        } else {
            p[7]
        };
        match begin(
            &authority,
            Directory {
                complete: true,
                targets: &targets,
            },
            question,
        ) {
            Decision::Read(id) => println!("read\t{id}"),
            Decision::Clarify => println!("clarify"),
        }
    }
}
