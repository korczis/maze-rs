use crate::types::cell::Cell;
use crate::types::grid::Grid;

pub fn format<T>(grid: &Grid<T>) -> String
where
    T: Cell + Clone,
{
    let mut res = String::from("+");
    res += &"---+".repeat(grid.x());
    res += "\n";

    for y in 0..grid.y() {
        let mut top = String::from("|");
        let mut bottom = String::from("+");

        for x in 0..grid.x() {
            top += &grid.cells[x][y].to_string();
            top += if grid.is_linked_indices(x, y, x + 1, y) {
                " "
            } else {
                "|"
            };
            bottom += if grid.is_linked_indices(x, y, x, y + 1) {
                "   +"
            } else {
                "---+"
            };
        }

        res += &top;
        res += "\n";
        res += &bottom;
        res += "\n";
    }

    res
}

#[cfg(test)]
mod tests {
    use crate::types::cell::BaseCell;
    use crate::types::grid::Grid;

    #[test]
    fn draws_walls_and_passages() {
        let mut grid: Grid<BaseCell> = Grid::new(2, 2);
        grid.link_indices(0, 0, 1, 0);
        grid.link_indices(1, 0, 1, 1);
        grid.link_indices(0, 1, 1, 1);
        assert_eq!(
            super::format(&grid),
            "+---+---+\n\
             |       |\n\
             +---+   +\n\
             |       |\n\
             +---+---+\n"
        );
        assert_eq!(grid.to_string(), super::format(&grid));
    }
}
