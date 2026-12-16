//! Maze generator algorithms. Every algorithm carves a perfect maze: a spanning tree of the
//! grid, where every cell is reachable from every other by exactly one path.

pub mod aldous_broder;
pub mod binary;
pub mod sidewinder;
pub mod wilson;

use crate::types::cell::Cell;
use crate::types::grid::Grid;

/// The generator algorithms, by their command-line names.
#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum Algorithm {
    AldousBroder,
    Binary,
    Sidewinder,
    Wilson,
}

impl Algorithm {
    /// Every algorithm, in command-line order.
    pub const ALL: [Algorithm; 4] = [
        Algorithm::AldousBroder,
        Algorithm::Binary,
        Algorithm::Sidewinder,
        Algorithm::Wilson,
    ];

    /// The command-line and API name, e.g. `aldous-broder`.
    pub fn name(self) -> &'static str {
        match self {
            Algorithm::AldousBroder => "aldous-broder",
            Algorithm::Binary => "binary",
            Algorithm::Sidewinder => "sidewinder",
            Algorithm::Wilson => "wilson",
        }
    }

    /// Carves a maze into `grid`, which must hold at least one cell.
    pub fn generate<T>(self, grid: &mut Grid<T>)
    where
        T: Cell + Clone,
    {
        match self {
            Algorithm::AldousBroder => grid.generate_aldous_broder(),
            Algorithm::Binary => grid.generate_binary(),
            Algorithm::Sidewinder => grid.generate_sidewinder(),
            Algorithm::Wilson => grid.generate_wilson(),
        }
    }
}

impl std::str::FromStr for Algorithm {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Algorithm::ALL
            .into_iter()
            .find(|a| a.name() == s)
            .ok_or_else(|| format!("unknown algorithm {s:?}"))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::types::cell::BaseCell;

    /// Asserts that `grid` is a perfect maze: links are symmetric, join adjacent cells only,
    /// number cells - 1, and reach every cell from (0, 0).
    pub(crate) fn assert_perfect<T: Cell + Clone>(grid: &Grid<T>) {
        let mut edges = 0;
        for (&(x1, y1), set) in &grid.links {
            for &(x2, y2) in set {
                assert_eq!(x1.abs_diff(x2) + y1.abs_diff(y2), 1, "link joins adjacent cells");
                assert!(grid.is_linked_indices(x2, y2, x1, y1), "link is symmetric");
                edges += 1;
            }
        }
        assert_eq!(edges / 2, grid.size() - 1, "a spanning tree has cells - 1 links");

        let mut seen = BTreeSet::from([(0, 0)]);
        let mut stack = vec![(0, 0)];
        while let Some((x, y)) = stack.pop() {
            for n in grid.neighbors_linked_indices(x, y) {
                if seen.insert((n.x(), n.y())) {
                    stack.push((n.x(), n.y()));
                }
            }
        }
        assert_eq!(seen.len(), grid.size(), "every cell is reachable");
    }

    #[test]
    fn every_algorithm_carves_a_perfect_maze_of_every_shape() {
        for algorithm in Algorithm::ALL {
            for (x, y) in [(1, 1), (1, 7), (7, 1), (2, 2), (5, 5), (12, 9)] {
                let mut grid: Grid<BaseCell> = Grid::new(x, y);
                algorithm.generate(&mut grid);
                assert_perfect(&grid);
            }
        }
    }

    #[test]
    fn names_round_trip() {
        for algorithm in Algorithm::ALL {
            assert_eq!(algorithm.name().parse::<Algorithm>(), Ok(algorithm));
        }
        assert_eq!(
            "maze".parse::<Algorithm>(),
            Err("unknown algorithm \"maze\"".to_string())
        );
    }
}
