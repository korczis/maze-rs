//! The README's examples are what the code prints: every fenced block that starts with
//! `$ maze`, `$ maze-server` or `$ curl 'http://localhost:5000...'` must show the exact output.

use std::process::Command;

/// The fenced blocks whose first line is a `$ ` command: (command, the lines after it).
fn command_blocks(readme: &str) -> Vec<(String, String)> {
    let mut blocks = Vec::new();
    let mut block: Option<Vec<&str>> = None;
    for line in readme.lines() {
        if line.starts_with("```") {
            match block.take() {
                Some(lines) => {
                    if let Some(command) = lines.first().and_then(|l| l.strip_prefix("$ ")) {
                        let output: String = lines[1..].iter().map(|l| format!("{l}\n")).collect();
                        blocks.push((command.to_string(), output));
                    }
                }
                None => block = Some(Vec::new()),
            }
        } else if let Some(lines) = block.as_mut() {
            lines.push(line);
        }
    }
    blocks
}

fn run(bin: &str, args: &[&str]) -> String {
    let out = Command::new(bin).args(args).output().unwrap();
    assert!(out.status.success(), "{bin} {args:?}");
    String::from_utf8(out.stdout).unwrap()
}

#[test]
fn readme_examples_print_what_they_show() {
    let readme = include_str!("../README.md");
    let mut checked = Vec::new();

    for (command, expected) in command_blocks(readme) {
        let words: Vec<&str> = command.split_whitespace().collect();
        let actual = match words[0] {
            "maze" => run(env!("CARGO_BIN_EXE_maze"), &words[1..]),
            "maze-server" => run(env!("CARGO_BIN_EXE_maze-server"), &words[1..]),
            "curl" => {
                let url = words[1].trim_matches('\'');
                let path = url.strip_prefix("http://localhost:5000").unwrap();
                format!("{}\n", maze::web::handle("GET", path).body)
            }
            _ => continue,
        };
        assert_eq!(actual, expected, "README block `$ {command}`");
        checked.push(command);
    }

    for command in ["maze --help", "maze-server --help", "curl"] {
        assert!(
            checked.iter().any(|c| c.starts_with(command)),
            "the README shows `$ {command}`: {checked:?}"
        );
    }
}

#[test]
fn finds_command_blocks_only() {
    let blocks = command_blocks("text\n```\n$ maze -x 1\nout\n```\n```\nplain\n```\n");
    assert_eq!(blocks, vec![("maze -x 1".to_string(), "out\n".to_string())]);
}
