import React from "react";
import ReactDOM from "react-dom/client";
import {flushSync} from "react-dom";
import {RouterProvider} from "react-router-dom";
import {fontsLoaded, fontsReady} from "@/lib/fonts";
import {startTheme} from "@/lib/theme";
import {router} from "@/router/default";
import "./styles/global.scss";

startTheme();

const start = () => ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
        <RouterProvider router={router}/>
    </React.StrictMode>,
);

if (fontsLoaded()) {
    // All at once, so that the first thing the browser draws after a refresh is the whole page.
    flushSync(start);
} else {
    void fontsReady().then(start);
}
