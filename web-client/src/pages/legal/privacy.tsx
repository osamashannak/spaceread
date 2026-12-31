import {LegalPage} from "./legal_page.tsx";
import {communityGuidelines} from "./guidelines_text.ts";
import {privacyPolicy} from "./privacy_text.ts";
import {termsOfService} from "./terms_text.ts";

export default function Privacy() {
    return <LegalPage document={privacyPolicy} others={[termsOfService, communityGuidelines]}/>;
}
