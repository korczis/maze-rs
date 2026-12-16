use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::ops::{Index, IndexMut};
use std::path::Path;

use rand::{Rng, RngExt};

use super::cell::Cell;
use crate::generator;
use crate::output;

/// Coordinates of a cell, `(x, y)`.
pub type Coord = (usize, usize);

/// A rectangular grid of cells and the passages (links) between them.
///
/// Links are kept in ordered maps so that every output derived from them (ASCII, JSON, PNG)
/// is the same for the same maze.
#[derive(Debug, Clone)]
pub struct Grid<T>
where
    T: Cell + Clone,
{
    x: usize,
    y: usize,
    pub cells: Vec<Vec<T>>,
    pub links: BTreeMap<Coord, BTreeSet<Coord>>,
}

impl<T> Grid<T>
where
    T: Cell + Clone,
{
    pub fn new(x: usize, y: usize) -> Grid<T> {
        let cells = (0..x)
            .map(|i| (0..y).map(|j| T::new(i, j)).collect())
            .collect();

        Grid {
            x,
            y,
            cells,
            links: BTreeMap::new(),
        }
    }

    pub fn print_ascii(&self) {
        print!("{}", self);
    }

    pub fn print_json(&self) {
        println!("{}", self.to_json());
    }

    pub fn generate_aldous_broder<R: Rng + ?Sized>(&mut self, rng: &mut R) {
        generator::aldous_broder::generate(self, rng)
    }

    pub fn generate_binary<R: Rng + ?Sized>(&mut self, rng: &mut R) {
        generator::binary::generate(self, rng)
    }

    pub fn generate_sidewinder<R: Rng + ?Sized>(&mut self, rng: &mut R) {
        generator::sidewinder::generate(self, rng)
    }

    pub fn generate_wilson<R: Rng + ?Sized>(&mut self, rng: &mut R) {
        generator::wilson::generate(self, rng)
    }

    pub fn is_linked_indices(&self, x1: usize, y1: usize, x2: usize, y2: usize) -> bool {
        self.links
            .get(&(x1, y1))
            .is_some_and(|set| set.contains(&(x2, y2)))
    }

    pub fn is_linked(&self, cell1: &T, cell2: &T) -> bool {
        self.is_linked_indices(cell1.x(), cell1.y(), cell2.x(), cell2.y())
    }

    pub fn link(&mut self, cell1: &T, cell2: &T) {
        self.link_indices(cell1.x(), cell1.y(), cell2.x(), cell2.y());
    }

    pub fn link_indices(&mut self, x1: usize, y1: usize, x2: usize, y2: usize) {
        self.link_pair(x1, y1, x2, y2);
        self.link_pair(x2, y2, x1, y1);
    }

    pub fn link_pair(&mut self, x1: usize, y1: usize, x2: usize, y2: usize) {
        self.links.entry((x1, y1)).or_default().insert((x2, y2));
    }

    pub fn neighbors(&self, cell: &T) -> Vec<T> {
        self.neighbors_indices(cell.x(), cell.y())
    }

    pub fn neighbors_indices(&self, x: usize, y: usize) -> Vec<T> {
        let mut res = Vec::with_capacity(4);

        if x > 0 {
            res.push(self.cells[x - 1][y].clone());
        }

        if x + 1 < self.x {
            res.push(self.cells[x + 1][y].clone());
        }

        if y > 0 {
            res.push(self.cells[x][y - 1].clone());
        }

        if y + 1 < self.y {
            res.push(self.cells[x][y + 1].clone());
        }

        res
    }

    pub fn neighbors_linked(&self, cell: &T) -> Vec<T> {
        self.neighbors_linked_indices(cell.x(), cell.y())
    }

    pub fn neighbors_linked_indices(&self, x: usize, y: usize) -> Vec<T> {
        self.neighbors_indices(x, y)
            .into_iter()
            .filter(|n| self.is_linked_indices(x, y, n.x(), n.y()))
            .collect()
    }

    /// A uniformly chosen cell. Panics on an empty grid.
    pub fn random_cell<R: Rng + ?Sized>(&self, rng: &mut R) -> T {
        let x = rng.random_range(0..self.x);
        let y = rng.random_range(0..self.y);

        self.cells[x][y].clone()
    }

    pub fn size(&self) -> usize {
        self.x * self.y
    }

    pub fn to_json(&self) -> String {
        output::json::format(self)
    }

    pub fn to_png(
        &self,
        cell_size: u32,
        wall_size: u32,
        color_cell: &[u8; 3],
        color_wall: &[u8; 3],
        path: impl AsRef<Path>,
    ) -> image::ImageResult<()> {
        output::png::format(self, cell_size, wall_size, color_cell, color_wall, path)
    }

    pub fn unlink(&mut self, cell1: &T, cell2: &T) {
        self.unlink_indices(cell1.x(), cell1.y(), cell2.x(), cell2.y());
    }

    pub fn unlink_indices(&mut self, x1: usize, y1: usize, x2: usize, y2: usize) {
        self.unlink_pair(x1, y1, x2, y2);
        self.unlink_pair(x2, y2, x1, y1);
    }

    pub fn unlink_pair(&mut self, x1: usize, y1: usize, x2: usize, y2: usize) {
        if let Some(set) = self.links.get_mut(&(x1, y1)) {
            set.remove(&(x2, y2));
            if set.is_empty() {
                self.links.remove(&(x1, y1));
            }
        }
    }

    pub fn visit<F>(&mut self, mut f: F)
    where
        F: FnMut(&mut Grid<T>, &T),
    {
        for x in 0..self.x {
            for y in 0..self.y {
                let cell = self.cells[x][y].clone();
                f(self, &cell);
            }
        }
    }

    pub fn x(&self) -> usize {
        self.x
    }

    pub fn y(&self) -> usize {
        self.y
    }
}

/// The maze as ASCII art.
impl<T> fmt::Display for Grid<T>
where
    T: Cell + Clone,
{
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&output::ascii::format(self))
    }
}

impl<T> Index<usize> for Grid<T>
where
    T: Cell + Clone,
{
    type Output = Vec<T>;

    fn index(&self, index: usize) -> &Vec<T> {
        &self.cells[index]
    }
}

impl<T> IndexMut<usize> for Grid<T>
where
    T: Cell + Clone + Copy,
{
    fn index_mut(&mut self, index: usize) -> &mut Vec<T> {
        &mut self.cells[index]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::cell::BaseCell;

    fn coords(cells: Vec<BaseCell>) -> Vec<Coord> {
        cells.iter().map(|c| (c.x(), c.y())).collect()
    }

    #[test]
    fn new_grid_has_every_cell_and_no_link() {
        let grid: Grid<BaseCell> = Grid::new(3, 2);
        assert_eq!((grid.x(), grid.y(), grid.size()), (3, 2, 6));
        assert_eq!((grid[2][1].x(), grid[2][1].y()), (2, 1));
        assert!(grid.links.is_empty());
    }

    #[test]
    fn neighbors_stay_inside_the_grid() {
        let grid: Grid<BaseCell> = Grid::new(3, 3);
        assert_eq!(coords(grid.neighbors_indices(0, 0)), vec![(1, 0), (0, 1)]);
        assert_eq!(
            coords(grid.neighbors(&grid[1][1])),
            vec![(0, 1), (2, 1), (1, 0), (1, 2)]
        );
        assert_eq!(coords(grid.neighbors_indices(2, 2)), vec![(1, 2), (2, 1)]);

        let single: Grid<BaseCell> = Grid::new(1, 1);
        assert!(single.neighbors_indices(0, 0).is_empty());
    }

    #[test]
    fn link_and_unlink_are_symmetric() {
        let mut grid: Grid<BaseCell> = Grid::new(2, 2);
        let a = grid[0][0];
        let b = grid[1][0];
        let c = grid[0][1];

        grid.link(&a, &b);
        grid.link(&a, &c);
        assert!(grid.is_linked(&a, &b) && grid.is_linked(&b, &a));
        assert!(!grid.is_linked_indices(1, 0, 0, 1));
        assert_eq!(coords(grid.neighbors_linked(&a)), vec![(1, 0), (0, 1)]);

        grid.unlink(&a, &b);
        assert!(!grid.is_linked(&a, &b) && !grid.is_linked(&b, &a));
        assert!(
            !grid.links.contains_key(&(1, 0)),
            "an empty link set is removed"
        );
        assert!(
            grid.links.contains_key(&(0, 0)),
            "a non-empty link set stays"
        );

        grid.unlink_pair(1, 1, 0, 0);
        assert_eq!(grid.links.len(), 2);
    }

    #[test]
    fn random_cell_is_inside_the_grid() {
        let grid: Grid<BaseCell> = Grid::new(4, 3);
        let mut rng = crate::generator::rng_from_seed(1);
        for _ in 0..50 {
            let cell = grid.random_cell(&mut rng);
            assert!(cell.x() < 4 && cell.y() < 3);
        }
    }

    #[test]
    fn index_mut_replaces_a_cell() {
        let mut grid: Grid<BaseCell> = Grid::new(2, 2);
        grid[1][1] = BaseCell::new(1, 1);
        assert_eq!(grid[1][1], BaseCell::new(1, 1));
    }

    #[test]
    fn visit_sees_every_cell_once() {
        let mut grid: Grid<BaseCell> = Grid::new(3, 2);
        let mut seen = Vec::new();
        grid.visit(|_, cell| seen.push((cell.x(), cell.y())));
        assert_eq!(seen, vec![(0, 0), (0, 1), (1, 0), (1, 1), (2, 0), (2, 1)]);
    }
}
