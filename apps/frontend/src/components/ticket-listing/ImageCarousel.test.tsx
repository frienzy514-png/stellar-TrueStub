import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";

// jsdom does not implement Element.scrollBy (used to keep the active
// thumbnail in view).
Element.prototype.scrollBy = jest.fn();
import ImageCarousel from "./ImageCarousel";
import ThumbnailNavigation from "./ThumbnailNavigation";

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { fill, priority, onLoadingComplete, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />;
  },
}));

const images = ["/a.jpg", "/b.jpg", "/c.jpg"];

describe("ImageCarousel accessibility (#742)", () => {
  it("prev/next controls have accessible names and announce the current slide", () => {
    render(<ImageCarousel images={images} currentIndex={1} onIndexChange={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Previous image" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next image" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Image 2 of 3");
  });

  it("arrow/Home/End keys navigate when the carousel region is focused", () => {
    const onIndexChange = jest.fn();
    render(<ImageCarousel images={images} currentIndex={1} onIndexChange={onIndexChange} />);
    const region = screen.getByRole("region", { name: "Image carousel" });
    fireEvent.keyDown(region, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenCalledWith(2);
    fireEvent.keyDown(region, { key: "ArrowLeft" });
    expect(onIndexChange).toHaveBeenCalledWith(0);
    fireEvent.keyDown(region, { key: "Home" });
    expect(onIndexChange).toHaveBeenCalledWith(0);
    fireEvent.keyDown(region, { key: "End" });
    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  it("thumbnails use roving tabindex and arrow-key navigation", () => {
    const onThumbnailClick = jest.fn();
    render(
      <ThumbnailNavigation images={images} currentIndex={0} onThumbnailClick={onThumbnailClick} />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("tabIndex", "0");
    expect(tabs[1]).toHaveAttribute("tabIndex", "-1");
    expect(tabs[0]).toHaveAccessibleName(/current/);
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(onThumbnailClick).toHaveBeenCalledWith(1);
  });
});
