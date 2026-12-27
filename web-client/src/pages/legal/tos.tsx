import {LegalPage} from "./legal_page.tsx";
import {privacyPolicy} from "./privacy_text.ts";
import {termsOfService} from "./terms_text.ts";

export default function TermsOfService() {
    return <LegalPage document={termsOfService} other={privacyPolicy}/>;
}
