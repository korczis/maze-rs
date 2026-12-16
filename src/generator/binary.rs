//! Binary tree: every cell links east or south, chosen at random.

use rand::seq::IndexedRandom;

use crate::types::cell::Cell;
use crate::types::grid::Grid;

pub fn generate<T>(grid: &mut Grid<T>)
where
    T: Cell + Clone,
{
    let mut rng = rand::rng();
    grid.visit(|grid, cell| {
        let mut cells: Vec<T> = Vec::with_capacity(2);

        if cell.x() + 1 < grid.x() {
            cells.push(grid[cell.x() + 1][cell.y()].clone());
        }

        if cell.y() + 1 < grid.y() {
            cells.push(grid[cell.x()][cell.y() + 1].clone());
        }

        if let Some(other) = cells.choose(&mut rng) {
            grid.link(cell, other);
        }
    });
}

#[cfg(test)]
mod tests {
    use crate::generator::tests::assert_perfect;
    use crate::types::cell::BaseCell;
    use crate::types::grid::Grid;

    #[test]
    fn carves_a_perfect_maze() {
        let mut grid: Grid<BaseCell> = Grid::new(10, 8);
        super::generate(&mut grid);
        assert_perfect(&grid);
    }
}
