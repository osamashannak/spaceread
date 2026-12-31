import styles from "../styles/layout.module.scss";
import Header from "../components/header.tsx";
import Footer from "../components/footer.tsx";
import {GoogleReCaptchaProvider} from "react-google-recaptcha-v3";
import {Outlet, ScrollRestoration, useLocation} from "react-router-dom";
import MobileNavigation from "../components/mobile_navigation.tsx";
import {useEffect, useState} from "react";
import {Helmet} from "@dr.pogodin/react-helmet";
import {ModalProvider} from "../components/provider/modal.tsx";
import {ToastProvider} from "../components/provider/toast.tsx";
import {getAccountSettings} from "../api/auth.ts";
import {useAppDispatch} from "../redux/hooks.ts";
import {setUser} from "../redux/slice/user_slice.ts";
import {recaptchaDisabled} from "../lib/recaptcha.ts";
import NotificationSummaryPoller from "../components/notification_summary_poller.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {useScrollMemory} from "../lib/scroll_memory.ts";
import {SITE_DESCRIPTION, SITE_TITLE} from "../lib/metadata.ts";
import {legalDocumentAt} from "../lib/legal_documents.ts";
import {hasSuggestions} from "../lib/side_column.ts";
import {IS_LIVE_SITE} from "../lib/features.ts";

export default function Layout() {

    const [width, setWidth] = useState(window.innerWidth);
    const dispatch = useAppDispatch();
    const {pathname} = useLocation();
    const isWide = width > 1300;
    const isPhone = width <= 768;
    // The search pages show their own suggestions when there's no room beside them.
    const isSearch = /^\/(professor|course)\/?$/.test(pathname);
    const withSuggestions = hasSuggestions(pathname);
    const hasColumn = isWide && (withSuggestions || Boolean(legalDocumentAt(pathname)));
    useScrollMemory();

    useEffect(() => {
        const handleResize = () => {
            setWidth(window.innerWidth);
        }

        window.addEventListener('resize', handleResize);

        return () => {
            window.removeEventListener('resize', handleResize);
        }
    }, []);

    useEffect(() => {
        getAccountSettings().then((user) => {
            dispatch(setUser(user ?? {status: "guest"}));
        });
    }, [dispatch]);

    return (
        <>
            <PageMetadata title={SITE_TITLE} description={SITE_DESCRIPTION}/>
            {IS_LIVE_SITE && <Helmet>
                <script async src="https://www.googletagmanager.com/gtag/js?id=G-8S359E0E82"></script>
                <script>
                    {`
                       window.dataLayer = window.dataLayer || [];
                       function gtag(){dataLayer.push(arguments);}
                       gtag('js', new Date());
                       gtag('config', 'G-8S359E0E82');
                    `}
                </script>
            </Helmet>}

            {isPhone ? <MobileNavigation/> : <Header withFollowUs={!isWide || !withSuggestions} withSmallPrint={!hasColumn}/>}
            <NotificationSummaryPoller/>

            <ScrollRestoration/>

            <main>
                <ToastProvider>
                    {recaptchaDisabled ? (
                        <ModalProvider>
                            <Outlet/>
                        </ModalProvider>
                    ) : (
                        <GoogleReCaptchaProvider
                            reCaptchaKey={import.meta.env.VITE_GOOGLE_RECAPTCHA_SITE_KEY}
                            useEnterprise={true}
                            scriptProps={{
                                async: true
                            }}>
                            <ModalProvider>
                                <Outlet/>
                            </ModalProvider>
                        </GoogleReCaptchaProvider>
                    )}
                </ToastProvider>
                {/* Without room beside the page, it comes at the end of it. */}
                {!isWide && !isSearch && withSuggestions && <Footer onPhone={isPhone}/>}
            </main>

            {hasColumn && <Footer beside/>}

            <div className={styles.right}/>

        </>
    )
}
