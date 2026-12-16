use std::path::Path;

use image::{ImageResult, Rgb, RgbImage};

use crate::types::cell::Cell;
use crate::types::grid::Grid;

/// Fills a rectangle, clipped to the image.
fn fill_rect(img: &mut RgbImage, x: u32, y: u32, width: u32, height: u32, color: Rgb<u8>) {
    let x_end = x.saturating_add(width).min(img.width());
    let y_end = y.saturating_add(height).min(img.height());
    for py in y..y_end {
        for px in x..x_end {
            img.put_pixel(px, py, color);
        }
    }
}

/// Draws the maze: cells of `cell_size` pixels separated by walls of `wall_size` pixels.
pub fn render<T>(
    grid: &Grid<T>,
    cell_size: u32,
    wall_size: u32,
    color_cell: &[u8; 3],
    color_wall: &[u8; 3],
) -> RgbImage
where
    T: Cell + Clone,
{
    let cols = grid.x() as u32;
    let rows = grid.y() as u32;
    let img_x = cols * cell_size + (cols + 1) * wall_size;
    let img_y = rows * cell_size + (rows + 1) * wall_size;
    let wall = Rgb(*color_wall);
    let step = cell_size + wall_size;

    log::info!("Rendering PNG, size: {}x{} px", img_x, img_y);
    let mut img = RgbImage::from_pixel(img_x, img_y, Rgb(*color_cell));

    // Top and left border
    fill_rect(&mut img, 0, 0, img_x, wall_size, wall);
    fill_rect(&mut img, 0, 0, wall_size, img_y - wall_size, wall);

    for x in 0..grid.x() {
        for y in 0..grid.y() {
            let (cx, cy) = (x as u32, y as u32);

            if !grid.is_linked_indices(x, y, x + 1, y) {
                log::debug!("right wall: ({}, {})", x, y);
                fill_rect(
                    &mut img,
                    (cx + 1) * step,
                    cy * step,
                    wall_size,
                    step + wall_size,
                    wall,
                );
            }

            if !grid.is_linked_indices(x, y, x, y + 1) {
                log::debug!("bottom wall: ({}, {})", x, y);
                fill_rect(
                    &mut img,
                    cx * step,
                    (cy + 1) * step,
                    step + wall_size,
                    wall_size,
                    wall,
                );
            }
        }
    }

    img
}

/// Draws the maze and writes it as a PNG file.
pub fn format<T>(
    grid: &Grid<T>,
    cell_size: u32,
    wall_size: u32,
    color_cell: &[u8; 3],
    color_wall: &[u8; 3],
    path: impl AsRef<Path>,
) -> ImageResult<()>
where
    T: Cell + Clone,
{
    let path = path.as_ref();
    log::info!("Writing maze to {:?}", path);
    render(grid, cell_size, wall_size, color_cell, color_wall).save(path)
}

#[cfg(test)]
mod tests {
    use image::Rgb;

    use crate::types::cell::BaseCell;
    use crate::types::grid::Grid;

    const WHITE: [u8; 3] = [255, 255, 255];
    const BLACK: [u8; 3] = [0, 0, 0];

    #[test]
    fn draws_walls_and_opens_passages() {
        let mut grid: Grid<BaseCell> = Grid::new(2, 1);
        grid.link_indices(0, 0, 1, 0);
        // cell 4 px, wall 1 px: 2 * 4 + 3 * 1 = 11 wide, 4 + 2 = 6 high
        let img = super::render(&grid, 4, 1, &WHITE, &BLACK);
        assert_eq!(img.dimensions(), (11, 6));
        assert_eq!(*img.get_pixel(0, 3), Rgb(BLACK), "left border");
        assert_eq!(*img.get_pixel(3, 0), Rgb(BLACK), "top border");
        assert_eq!(*img.get_pixel(2, 3), Rgb(WHITE), "inside the first cell");
        assert_eq!(
            *img.get_pixel(5, 3),
            Rgb(WHITE),
            "the passage between the cells"
        );
        assert_eq!(*img.get_pixel(10, 3), Rgb(BLACK), "right border");
        assert_eq!(*img.get_pixel(5, 5), Rgb(BLACK), "bottom border");
    }

    #[test]
    fn writes_a_png_file() {
        let grid: Grid<BaseCell> =
            crate::generator::generate_maze(crate::generator::Algorithm::Binary, 3, 3, 1);
        let dir = std::env::temp_dir().join(format!("maze-png-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("maze.png");

        grid.to_png(10, 2, &WHITE, &BLACK, &path).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
        assert_eq!(image::open(&path).unwrap().width(), 3 * 10 + 4 * 2);

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
