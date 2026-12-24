// First: it has to run before the router is created.
import './lib/scroll_memory.ts'
import React from 'react'
import ReactDOM from 'react-dom/client'
import {flushSync} from "react-dom";
import './styles/global.scss'
import {RouterProvider} from "react-router-dom";
import Router from "./router/default.tsx";
import store from "./redux/store.ts";
import {Provider} from "react-redux";
import {HelmetProvider} from "@dr.pogodin/react-helmet";
import * as Sentry from "@sentry/react";
import {startTheme} from "./lib/theme.ts";
import {fontsLoaded, fontsReady} from "./lib/fonts.ts";
import {skipTransitionsAfterSwipe} from "./lib/view_transition.ts";
import {warmPlanner} from "./lib/planner_page.ts";
import {PLANNER_OPEN} from "./lib/features.ts";

Sentry.init({
    dsn: "https://b5d6c7156ec8549a355faab8bec60b5d@o4510010116341760.ingest.de.sentry.io/4510010117980240",
    integrations: [
        Sentry.browserTracingIntegration()
    ],
    tracePropagationTargets: [
        /^https:\/\/professor\.api\.spaceread\.net\/.*/,
        // Without the tracing headers, browsers don't ask the server for permission before loading the classes.
        /^https:\/\/course\.api\.spaceread\.net\/(?!schedule\/).*/,
        /^https:\/\/auth\.api\.spaceread\.net\/.*/
    ],
    tracesSampleRate: 0.1
});

startTheme();
skipTransitionsAfterSwipe();
if (PLANNER_OPEN) {
    warmPlanner();
}

const start = () => ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <Provider store={store}>
            <HelmetProvider>
                <RouterProvider router={Router}/>
            </HelmetProvider>
        </Provider>
    </React.StrictMode>,
);

if (fontsLoaded()) {
    // All at once, so a refresh has the whole page ready for the first thing the browser draws.
    flushSync(start);
} else {
    fontsReady().then(start);
}
