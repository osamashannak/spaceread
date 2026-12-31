import {parseLegalText, type LegalDocument} from "../../lib/legal_document.ts";

// Some clauses are worded for UAE law, so don't shorten them without checking:
// - The license (3.5) has to name the rights, purpose, duration and place to be valid (Copyright Law, article 9), and
//   can't cover future works (article 15).
// - Liability for fraud, gross fault and harmful acts can't be excluded, so 8.1 leaves it out of the limits. Without
//   that, the whole section could fail.
export const termsOfService: LegalDocument = {
    path: "/terms-of-service",
    title: "Terms of Service",
    description: "Terms of Service for using SpaceRead, including study materials, professor reviews, moderation, and complaints.",
    lastUpdated: "January 1, 2027",
    notice: "SpaceRead is a free, student-run site, independent of every university listed here. These Terms explain how the site works. For everyday tips on reviews and uploads, see our [Community Guidelines](/guidelines).",
    sections: parseLegalText(`
# Welcome to SpaceRead

**Your agreement.** Using SpaceRead (formerly UAEU Space), creating an account, or submitting content means you agree to these Terms and our [Community Guidelines](/guidelines). If you do not agree, do not use SpaceRead.

**What SpaceRead offers.** "SpaceRead", "we" and "us" mean this website, its services and the people who run them. SpaceRead is a free platform for student-shared study materials, professor reviews and ratings, and a course schedule planner. "Content" means anything submitted here, including reviews, ratings, replies, images, GIFs, files, file names, reports and requests.

**Our role.** We host and display content created by users. We are not its author, do not adopt it as our own and, to the fullest extent permitted by law, are not responsible for it. Organizing, moderating, aggregating or translating user content does not make us its author or publisher.

# Eligibility and your account

**Who can use SpaceRead.** SpaceRead is for current and former students of supported universities. To submit content or hold an account, you must be at least 18 and not currently suspended or banned by us.

**Your account.** Provide accurate account details, including an email address you control, keep your login details private, and let us know about any unauthorized access. You are responsible for all activity on your account.

**Privacy.** Our [Privacy Policy](/privacy) explains how we handle information. By submitting content or creating or holding an account, you confirm you have read it and consent to that processing, including outside the UAE. You can withdraw consent anytime under [Section 3.2](/privacy#3.2).

# Your content

**Your responsibility.** You are solely responsible for everything you post or upload. Each time you submit content, you confirm that:
- You own it or have all permissions needed to share it and grant our license below (including written permission where required by law).
- Your reviews and replies are truthful and based on your own first-hand experience.
- Your submission follows these Terms, our [Community Guidelines](/guidelines) and applicable law.

**Study materials.** Upload only materials you have the right to share (having a copy does not give you the right to share it). For each file, you confirm that it contains no confidential or personal information about anyone (including in comments, hidden text or metadata) and was not obtained through unauthorized access, a breach of confidentiality or academic dishonesty. Shared files are for personal, non-commercial study only. Do not sell them, republish them or strip attribution, and open downloaded files at your own risk.

**Editing and deletion.** Reviews cannot be edited after posting. You can delete your reviews, replies and account uploads on SpaceRead, or [contact us](#12.3) to request removal.

**Ownership.** You keep ownership of your content. To the fullest extent permitted by law, you agree not to assert moral rights against us for hosting, formatting, converting, translating, moderating or removing it.

**License to SpaceRead.** Each time you submit content, you grant us a non-exclusive, royalty-free license for that content:
- **Rights:** to store, reproduce, convert, translate, display, distribute and make it available to the public online, and let our service providers do so on our behalf.
- **Purpose:** to operate, promote, protect and improve SpaceRead.
- **Place:** worldwide.
- **Duration:** from submission until removal (or the full term of legal protection if not removed), continuing after removal only for copies retained under [Section 7](/privacy#7) of our Privacy Policy.

**SpaceRead, open-source and university marks.** Our name, logo and design belong to us or our licensors and are not licensed to you. Our source code uses a separate open-source license that these Terms do not limit. University names and logos belong to their owners and are used for identification only, without implying affiliation or endorsement.

# Rules

Follow our [Community Guidelines](/guidelines) and applicable law. You agree not to:
- Break any applicable law or help someone else do so.
- Post defamatory, false or unsubstantiated claims, or content unlawful in the UAE (including insulting a religion, disrespecting the State, its leadership, symbols or institutions, inciting hatred, spreading false rumors, or harming public order, morals, health or national security).
- Post abusive, harassing, threatening, discriminatory or sexual content, or anything that sexualizes, exploits or endangers a child.
- Infringe anyone's copyright, privacy or other rights, or impersonate anyone or fake an affiliation.
- Manipulate ratings (like duplicate or paid reviews, or asking others to skew ratings) or send bad-faith reports or complaints.
- Try to identify a review or reply author, or contact, pressure or retaliate against anyone over one.
- Upload malware, bypass limits or security, access systems or data without permission, or disrupt SpaceRead.
- Scrape or collect data automatically without our written consent (standard search indexing of public pages is fine), or advertise, promote products or collect donations without our written consent and any license required by law.

# Moderation

**How we moderate.** We may review content using automated tools, third-party services or human moderators, and may refuse, hide or remove any content, or disable reviews, ratings or replies on any page, with or without notice, if it breaks these Terms or the law, creates risk or does not fit SpaceRead.

**No duty to monitor.** We have no obligation to monitor, host or keep any content, and not taking action does not waive our right to act later.

**Appeals.** If your content is removed or your access is restricted, [contact us](#12.3). We may review your request if we can verify it is yours, though we are not required to restore content.

# Complaints and copyright

**Reporting content.** Anyone can report reviews, replies or files on SpaceRead, or [contact us](#12.3) about any content with the page URL, specific content, and why it breaks these Terms or the law. Listed professors also have options in [Section 9](/privacy#9) of our Privacy Policy.

**Copyright notices.** To report copyright infringement, [contact us](#12.3) with:
- Your full name and contact details.
- The work claimed to be infringed and where the material appears on SpaceRead.
- A good-faith statement that the use is not authorized by the owner, its agent or the law.
- A statement that your notice is accurate and you are the owner or authorized to act for them.
We may ask for proof of ownership or authority. If your upload was removed by mistake, reach out explaining your right to share it, and we may restore it at our discretion.

**How we handle notices.** We review notices in a reasonable time, may ask for proof of identity or extra details, and do not have to act on incomplete or bad-faith notices. Taking action on a notice or legal request is not an admission of liability or that the content broke these Terms or the law. We may suspend or ban repeat violators, and content removed for infringing rights may not be re-uploaded.

# Disclaimers

**As-is service.** SpaceRead is free and provided "AS IS" and "AS AVAILABLE". To the fullest extent permitted by law, we disclaim all warranties, express or implied, including fitness for a particular purpose, non-infringement, accuracy, availability, security, or any guarantee that content will be published or kept.

**Reviews, listings and planner.** Reviews reflect user opinions, not SpaceRead, and may be inaccurate or outdated, so do not make major academic decisions based on SpaceRead alone. Professor, course and schedule listings may be incomplete or out of date, and listing someone does not imply their approval. The schedule planner is only a planning aid and does not register you for classes; always confirm schedules and degree requirements with your university. Automated translations may have errors, and the original text prevails.

**Third parties and university data.** SpaceRead links to and uses third-party services (some of which may show ads) that we do not control; you use them at your own risk under their terms. Course and class data comes from the universities concerned, which are not responsible for how it appears here.

# Limitation of liability

**What cannot be excluded.** Nothing in these Terms excludes or limits liability that cannot be excluded or limited under UAE law, including liability for fraud, gross fault or harmful acts. The rest of this section applies only as far as the law allows.

**Exclusions.** We are not liable for:
- User content or user conduct on or off SpaceRead, or academic decisions based on SpaceRead.
- Moderating, withholding, removing or keeping content.
- Outages, errors, lost data, or unauthorized access where we took reasonable security measures.
- Third-party services, websites or advertising.
- Events beyond our reasonable control, such as provider outages, cyberattacks or natural disasters.
- Indirect or consequential loss, or loss of revenue, opportunity, reputation or goodwill.

**Liability cap.** Subject to [Section 8.1](#8.1), our total liability to you for all claims related to SpaceRead or these Terms will not exceed AED 1,000.

**Protected people and content disputes.** This section also protects the people who operate, moderate, maintain and contribute to SpaceRead, who may rely on it directly. Disputes over content are between the poster and the affected person; subject to [Section 8.1](#8.1) and to the fullest extent permitted by law, you release SpaceRead and those people from claims arising from them.

# Indemnity

**Your indemnity.** To the extent permitted by law, you agree to indemnify SpaceRead and the people who operate, moderate, maintain and contribute to it against losses, damages and reasonable legal costs from legal claims or proceedings arising from your content, your misuse of SpaceRead, or your violation of these Terms, the law or someone else's rights. This does not cover losses to the extent caused by our own fraud, gross fault or violation of law.

**Handling claims.** We will let you know about a claim when we reasonably can, and may control our defense and settlement. You agree to cooperate fully (including providing supporting facts and evidence) and not settle any claim in a way that admits liability or puts obligations on SpaceRead without our written consent.

# Ending access

**By us.** We may suspend or end your access, or change or shut down any part of SpaceRead, at any time, with or without notice, where allowed by law (for example, for breaking these Terms or for safety, technical or legal reasons).

**By you.** You can stop using SpaceRead anytime, or [contact us](#12.3) to delete your account. Content you posted may stay published after account deletion unless you delete it first or ask us to remove it.

**What continues.** Sections 2.3, 3, 6.3, 7, 8, 9, 10.2, 11 and 12 continue to apply after your access ends.

# Governing law and disputes

**UAE law and courts.** These Terms and any related dispute are governed by the federal laws of the United Arab Emirates.

**Informal resolution.** Where allowed by law, before starting a legal claim against us, please [contact us](#12.3) and give us 30 days to try to resolve it informally, except where urgent court relief is needed. Unresolved disputes go to the exclusive jurisdiction of the courts of the UAE.

# General terms

**Changes.** We may update these Terms anytime. Updates apply from the date posted here: they do not apply retroactively to earlier events, but they govern ongoing hosting, moderation, preservation and removal of existing content. Continuing to use SpaceRead means you accept them.

**Agreement and interpretation.** These Terms, our [Community Guidelines](/guidelines) and our [Privacy Policy](/privacy) are our entire agreement and replace earlier versions from the date posted, without erasing obligations from earlier versions. If any part is unenforceable, it applies as far as the law allows and the rest stays in force. Not enforcing a right is not a waiver. You cannot transfer these Terms; we may transfer them to a successor operator or entity. Except for the protected people in [Section 8.4](#8.4) and [Section 9.1](#9.1), these Terms create no third-party rights. English prevails over translations unless applicable law requires Arabic, and our electronic records count as valid evidence of this agreement.

**Contact us.** Send questions, notices, appeals or reports to contact@spaceread.net.
`)
};
