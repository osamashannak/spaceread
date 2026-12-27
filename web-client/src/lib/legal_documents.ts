import type {LegalDocument} from "./legal_document.ts";
import {privacyPolicy} from "../pages/legal/privacy_text.ts";
import {termsOfService} from "../pages/legal/terms_text.ts";

const documents: LegalDocument[] = [termsOfService, privacyPolicy];

/** The legal document at an address, if there is one. */
export function legalDocumentAt(pathname: string) {
    const path = pathname.replace(/\/+$/, "");
    return documents.find((document) => document.path === path);
}
