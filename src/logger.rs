//! Log lines on stderr, each with a UTC timestamp to the millisecond:
//!
//! ```text
//! [2026-12-16T20:18:07.123Z INFO  maze] Generating maze using the binary algorithm, seed 42
//! ```
//!
//! `RUST_LOG` sets the levels as in `env_logger`; each `-v` raises the level of every module:
//! one to warn, two to info, three or more to debug.

use env_logger::{Builder, Env};
use log::LevelFilter;

/// The level that `verbosity` times `-v` selects, or `None` to leave it to `RUST_LOG`.
pub fn level(verbosity: u8) -> Option<LevelFilter> {
    match verbosity {
        0 => None,
        1 => Some(LevelFilter::Warn),
        2 => Some(LevelFilter::Info),
        _ => Some(LevelFilter::Debug),
    }
}

/// The logger configuration: `RUST_LOG` from `env`, millisecond timestamps, and the level of
/// `verbosity`.
pub fn builder(env: Env<'_>, verbosity: u8) -> Builder {
    let mut builder = Builder::from_env(env);
    builder.format_timestamp_millis();
    if let Some(level) = level(verbosity) {
        builder.filter_level(level);
    }
    builder
}

/// Installs the logger for the process. Call once, at start.
pub fn init(verbosity: u8) {
    builder(Env::default(), verbosity).init();
}

#[cfg(test)]
mod tests {
    use std::io::{self, Write};
    use std::sync::{Arc, Mutex};

    use env_logger::Target;
    use log::{Level, Log, Record};

    use super::*;

    /// An environment whose variables are never set, so `RUST_LOG` cannot change the result.
    fn unset_env() -> Env<'static> {
        Env::new()
            .filter("MAZE_TEST_UNSET_LOG")
            .write_style("MAZE_TEST_UNSET_LOG_STYLE")
    }

    #[derive(Clone, Default)]
    struct Capture(Arc<Mutex<Vec<u8>>>);

    impl Write for Capture {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    /// True when `s` is `YYYY-MM-DDTHH:MM:SS.mmmZ`.
    fn is_millis_timestamp(s: &str) -> bool {
        let pattern = "dddd-dd-ddTdd:dd:dd.dddZ";
        s.len() == pattern.len()
            && s.chars().zip(pattern.chars()).all(|(c, p)| match p {
                'd' => c.is_ascii_digit(),
                _ => c == p,
            })
    }

    #[test]
    fn each_line_starts_with_a_millisecond_timestamp() {
        let capture = Capture::default();
        let logger = builder(unset_env(), 2)
            .target(Target::Pipe(Box::new(capture.clone())))
            .write_style(env_logger::WriteStyle::Never)
            .build();

        logger.log(
            &Record::builder()
                .args(format_args!("hello"))
                .level(Level::Info)
                .target("maze")
                .build(),
        );
        logger.flush();

        let line = String::from_utf8(capture.0.lock().unwrap().clone()).unwrap();
        let (stamp, rest) = line[1..]
            .split_once(' ')
            .expect("a timestamp, then the level");
        assert!(line.starts_with('['), "{line:?}");
        assert!(is_millis_timestamp(stamp), "{line:?}");
        assert_eq!(rest, "INFO  maze] hello\n");
    }

    #[test]
    fn each_v_raises_the_level() {
        assert_eq!(level(0), None);
        assert_eq!(level(1), Some(LevelFilter::Warn));
        assert_eq!(level(2), Some(LevelFilter::Info));
        assert_eq!(level(3), Some(LevelFilter::Debug));
        assert_eq!(level(9), Some(LevelFilter::Debug));

        assert_eq!(builder(unset_env(), 1).build().filter(), LevelFilter::Warn);
        assert_eq!(builder(unset_env(), 3).build().filter(), LevelFilter::Debug);
    }

    #[test]
    fn without_v_rust_log_decides() {
        // An unset variable leaves env_logger's default: errors only.
        assert_eq!(builder(unset_env(), 0).build().filter(), LevelFilter::Error);
        let env = unset_env().default_filter_or("debug");
        assert_eq!(builder(env, 0).build().filter(), LevelFilter::Debug);
    }

    #[test]
    fn the_timestamp_check_refuses_other_shapes() {
        assert!(is_millis_timestamp("2026-12-16T20:18:07.123Z"));
        assert!(!is_millis_timestamp("2026-12-16T20:18:07Z"));
        assert!(!is_millis_timestamp("2026-12-16T20:18:07.12xZ"));
    }
}
