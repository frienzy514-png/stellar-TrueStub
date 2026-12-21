import { fireEvent, render, screen } from "@testing-library/react";
import ImageCarousel from "./ImageCarousel";
import ThumbnailNavigation from "./ThumbnailNavigation";

const images = ["/a.jpg", "/b.jpg", "/c.jpg"];

describe("ImageCarousel accessibility", () => {
  it("exposes accessible names and announces the active slide", () => {
    render(
      <ImageCarousel images={images} currentIndex={1} onIndexChange={jest.fn()} />,
    );

    expect(screen.getByRole("button", { name: "Previous image" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next image" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Image 2 of 3");
  });

  it("handles arrow, Home and End keys inside the carousel", () => {
    const onIndexChange = jest.fn();
    render(
      <ImageCarousel images={images} currentIndex={1} onIndexChange={onIndexChange} />,
    );

    const carousel = screen.getByRole("region", { name: "Image carousel" });
    fireEvent.keyDown(carousel, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenCalledWith(2);

    fireEvent.keyDown(carousel, { key: "ArrowLeft" });
    expect(onIndexChange).toHaveBeenCalledWith(0);

    fireEvent.keyDown(carousel, { key: "Home" });
    expect(onIndexChange).toHaveBeenCalledWith(0);

    fireEvent.keyDown(carousel, { key: "End" });
    expect(onIndexChange).toHaveBeenCalledWith(2);
  });
});

describe("ThumbnailNavigation accessibility", () => {
  it("uses a roving tabindex and moves selection with arrow keys", () => {
    const onThumbnailClick = jest.fn();
    render(
      <ThumbnailNavigation
        images={images}
        currentIndex={0}
        onThumbnailClick={onThumbnailClick}
      />,
    );

    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    expect(tabs[1]).toHaveAttribute("tabindex", "-1");
    expect(tabs[0]).toHaveAccessibleName(/image 1 of 3 \(current\)/i);

    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(onThumbnailClick).toHaveBeenLastCalledWith(1);
    expect(tabs[1]).toHaveFocus();

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(onThumbnailClick).toHaveBeenLastCalledWith(2);

    fireEvent.keyDown(tabs[2], { key: "Home" });
    expect(onThumbnailClick).toHaveBeenLastCalledWith(0);
  });
});
