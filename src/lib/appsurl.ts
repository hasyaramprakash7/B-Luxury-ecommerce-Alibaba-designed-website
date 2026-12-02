/**
 * Public address for sharing a vendor store. Shared links use the vendor-app address
 * (bluxury-apps…), which the installed B Luxury app does not capture, so a friend's
 * phone opens the link in Chrome, where the store can be installed as its own app.
 * Local or custom hosts are returned unchanged.
 */
export const appsOrigin = (origin: string): string => origin.replace('//bluxury-ecommerce-website.', '//bluxury-apps.');
