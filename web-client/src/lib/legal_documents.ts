import type {LegalSection} from "./legal_document.ts";
import {privacyPolicy} from "../pages/legal/privacy_text.ts";
import {termsOfService} from "../pages/legal/terms_text.ts";

const documents: { path: string, title: string, sections: LegalSection[] }[] = [termsOfService, privacyPolicy];

/** The long legal document at an address, if there is one. Its sections are listed beside it. */
export function legalDocumentAt(pathname: string) {
    const path = pathname.replace(/\/+$/, "");
    return documents.find((document) => document.path === path);
}
