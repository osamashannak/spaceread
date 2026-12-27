/// <reference types="vite/client" />

interface Window {
    // Microsoft Clarity, added by index.html. Missing when it's blocked.
    clarity?: (...args: unknown[]) => void;
}
