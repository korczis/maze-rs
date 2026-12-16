//! The `maze` binary, run as a user runs it.

use std::path::PathBuf;
use std::process::{Command, Output};

fn maze(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_maze"))
        .args(args)
        .env_remove("RUST_LOG")
        .output()
        .expect("the maze binary runs")
}

fn stdout(args: &[&str]) -> String {
    let out = maze(args);
    assert!(
        out.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap()
}

fn scratch_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("maze-cli-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn prints_an_ascii_maze_by_default() {
    let out = stdout(&[]);
    let lines: Vec<&str> = out.lines().collect();
    assert_eq!(lines.len(), 2 * 5 + 1);
    assert_eq!(lines[0], "+---+---+---+---+---+");
}

#[test]
fn the_same_seed_prints_the_same_maze() {
    for algorithm in ["aldous-broder", "binary", "sidewinder", "wilson"] {
        let args = [
            "-a", algorithm, "-x", "12", "-y", "8", "-f", "json", "--seed", "2016",
        ];
        let first = stdout(&args);
        assert_eq!(first, stdout(&args), "{algorithm}");

        let other = stdout(&[
            "-a", algorithm, "-x", "12", "-y", "8", "-f", "json", "--seed", "2017",
        ]);
        assert_ne!(first, other, "{algorithm}");

        let json: serde_json::Value = serde_json::from_str(&first).unwrap();
        assert_eq!(
            (json["x"].as_u64(), json["y"].as_u64()),
            (Some(12), Some(8))
        );
        assert_eq!(json["links"].as_array().unwrap().len(), 2 * (12 * 8 - 1));
    }
}

#[test]
fn the_same_seed_prints_the_same_ascii_maze() {
    let args = ["-x", "6", "-y", "4", "--seed", "7"];
    assert_eq!(stdout(&args), stdout(&args));
}

#[test]
fn writes_a_png_file() {
    let dir = scratch_dir("png");
    let out = Command::new(env!("CARGO_BIN_EXE_maze"))
        .args([
            "-f", "png", "-x", "3", "-y", "2", "-c", "10", "-w", "2", "--seed", "1",
        ])
        .args(["--color-cell", "rebeccapurple", "--color-wall", "#00ff00"])
        .current_dir(&dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );

    let img = image::open(dir.join("output.png")).unwrap().to_rgb8();
    assert_eq!(img.dimensions(), (3 * 10 + 4 * 2, 2 * 10 + 3 * 2));
    assert_eq!(img.get_pixel(0, 0).0, [0, 255, 0], "wall colour");
    assert_eq!(img.get_pixel(5, 5).0, [102, 51, 153], "cell colour");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn reports_a_png_it_cannot_write() {
    let dir = scratch_dir("png-blocked");
    std::fs::create_dir_all(dir.join("output.png")).unwrap();
    let out = Command::new(env!("CARGO_BIN_EXE_maze"))
        .args(["-f", "png", "-x", "2", "-y", "2"])
        .current_dir(&dir)
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(String::from_utf8_lossy(&out.stderr).contains("Cannot write output.png"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn shows_the_solution_both_ways() {
    let out = stdout(&["-s", "-x", "4", "-y", "3", "--seed", "3", "-vv"]);
    assert!(out.contains("Solution\n") && out.contains("Solution (Reversed)\n"));
    assert_eq!(out.lines().count(), 3 * (2 * 3 + 1) + 2);
}

#[test]
fn log_lines_carry_a_timestamp_and_the_seed() {
    let out = maze(&["-vv", "-x", "2", "-y", "2", "--seed", "5"]);
    assert!(out.status.success());
    let stderr = String::from_utf8(out.stderr).unwrap();
    let line = stderr.lines().next().expect("-vv logs at info level");
    // [2026-12-16T20:18:07.123Z INFO  maze] Generating maze using ...
    let (stamp, rest) = line.strip_prefix('[').unwrap().split_once(' ').unwrap();
    assert_eq!(
        (stamp.len(), &stamp[4..5], &stamp[10..11]),
        (24, "-", "T"),
        "{line}"
    );
    assert!(stamp.ends_with('Z'), "{line}");
    assert!(rest.starts_with("INFO  maze] Generating maze"), "{line}");
    assert!(rest.ends_with("seed 5"), "{line}");

    let quiet = maze(&["-x", "2", "-y", "2"]);
    assert!(
        quiet.stderr.is_empty(),
        "without -v nothing below error is logged"
    );
}

#[test]
fn refuses_invalid_input() {
    for args in [
        &["-x", "0"][..],
        &["-y", "ten"],
        &["--seed", "-1"],
        &["--color-wall", "not-a-colour"],
        &["-a", "maze"],
        &["-f", "gif"],
    ] {
        let out = maze(args);
        assert!(!out.status.success(), "{args:?} must be refused");
        assert!(out.stdout.is_empty(), "{args:?} prints no maze");
    }
}

#[test]
fn prints_its_version() {
    assert_eq!(
        stdout(&["--version"]),
        format!("maze {}\n", env!("CARGO_PKG_VERSION"))
    );
}
