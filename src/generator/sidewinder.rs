//! Sidewinder: rows of east-running passages, each run closed by one link south.

use rand::seq::IndexedRandom;
use rand::{Rng, RngExt};

use crate::types::cell::Cell;
use crate::types::grid::{Coord, Grid};

pub fn generate<T, R>(grid: &mut Grid<T>, rng: &mut R)
where
    T: Cell + Clone,
    R: Rng + ?Sized,
{
    for y in 0..grid.y() {
        let mut run: Vec<Coord> = Vec::new();
        for x in 0..grid.x() {
            run.push((x, y));

            let at_eastern_boundary = x + 1 == grid.x();
            let at_southern_boundary = y + 1 == grid.y();
            let close_out = at_eastern_boundary || (!at_southern_boundary && rng.random::<bool>());

            if close_out {
                let &(mx, my) = run.choose(rng).expect("a run holds the current cell");
                if !at_southern_boundary {
                    grid.link_indices(mx, my, mx, my + 1);
                }
                run.clear();
            } else {
                grid.link_indices(x, y, x + 1, y);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::generator::tests::assert_perfect;
    use crate::types::cell::BaseCell;
    use crate::types::grid::Grid;

    #[test]
    fn carves_a_perfect_maze() {
        let mut grid: Grid<BaseCell> = Grid::new(10, 8);
        super::generate(&mut grid, &mut crate::generator::rng_from_seed(7));
        assert_perfect(&grid);
    }
}
