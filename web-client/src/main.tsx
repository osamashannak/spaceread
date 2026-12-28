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
import {IS_LIVE_SITE, PLANNER_OPEN} from "./lib/features.ts";

// Reports have the page's address in them, and the emailed link to this page has a secret in its address.
// index.html leaves out Clarity here for the same reason.
if (IS_LIVE_SITE && !/^\/reset-password\/?$/.test(window.location.pathname)) {
    Sentry.init({
        dsn: "https://b5d6c7156ec8549a355faab8bec60b5d@o4510010116341760.ingest.de.sentry.io/4510010117980240",
        integrations: [
            Sentry.browserTracingIntegration()
        ],
        // The services don't read the tracing headers, and with them browsers ask the server for permission before
        // every request.
        tracePropagationTargets: [],
        tracesSampleRate: 0.1
    });
}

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
