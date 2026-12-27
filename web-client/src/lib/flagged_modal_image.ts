import flaggedImage from "../assets/images/flagged_modal_image.png";

const reviewCheckImagePreloadId = "review-check-image-preload";
let reviewCheckImagePreloadStarted = false;

export function preloadFlaggedModalImage() {
    if (reviewCheckImagePreloadStarted) return;
    reviewCheckImagePreloadStarted = true;

    const link = document.getElementById(reviewCheckImagePreloadId) as HTMLLinkElement | null;
    if (!link) {
        const preload = document.createElement("link");
        preload.id = reviewCheckImagePreloadId;
        preload.rel = "preload";
        preload.as = "image";
        preload.href = flaggedImage;
        document.head.appendChild(preload);
    }

    const image = new Image();
    image.src = flaggedImage;
    if (image.decode) {
        void image.decode().catch(() => undefined);
    }
}
