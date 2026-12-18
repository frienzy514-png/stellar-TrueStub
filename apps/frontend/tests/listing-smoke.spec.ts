import { test, expect } from '@playwright/test';

test.describe('Listing browse and detail smoke flow', () => {
  test('browses listings and opens a listing detail page', async ({ page }) => {
    // Navigate to the listings browse page
    await page.goto('/listings');

    // Wait for the listings list to be visible using a stable selector
    const listingsList = page.getByTestId('listings-list');
    await expect(listingsList).toBeVisible();

    // Select the first listing card using a stable selector
    const firstListing = listingsList.getByTestId('listing-card').first();
    await expect(firstListing).toBeVisible();

    // Capture the listing title to assert it on the detail page
    const listingTitle = firstListing.getByTestId('listing-title');
    await expect(listingTitle).toBeVisible();
    const titleText = (await listingTitle.textContent())?.trim();
    expect(titleText).toBeTruthy();

    // Open the listing detail page
    await firstListing.getByTestId('listing-link').click();

    // Assert we navigated to a detail page
    await expect(page).toHaveURL(/\/listings\/.+/);

    // Assert key detail content is rendered
    const detailTitle = page.getByTestId('listing-detail-title');
    await expect(detailTitle).toBeVisible();
    await expect(detailTitle).toHaveText(titleText!);

    await expect(page.getByTestId('listing-detail-price')).toBeVisible();
    await expect(page.getByTestId('listing-detail-description')).toBeVisible();
  });
});