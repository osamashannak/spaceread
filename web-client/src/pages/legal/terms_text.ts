import {parseLegalText, type LegalDocument} from "../../lib/legal_document.ts";

// Some clauses are worded for UAE law, so don't shorten them without checking:
// - The license (7.2) has to name the rights, purpose, duration and place to be valid (Copyright Law, article 9), and
//   can't cover future works (article 15).
// - Liability for fraud, gross fault and harmful acts can't be excluded, so 10.1 leaves it out of the limits. Without
//   that, the whole section could fail.
export const termsOfService: LegalDocument = {
    path: "/terms-of-service",
    title: "Terms of Service",
    description: "Terms of Service governing the use of SpaceRead, including study materials, professor reviews, moderation, and complaints.",
    lastUpdated: "December 28, 2026",
    notice: "SpaceRead is an independent, student-led website. It is not affiliated with, endorsed by, or connected to any university listed on it. Reviews and files come from users, who are legally responsible for what they post.",
    sections: parseLegalText(`
# Introduction

**Agreement.** These Terms of Service ("Terms") are a legal agreement between you and SpaceRead, formerly known as UAEU Space. You accept them when you submit content, rate or report something, create or use an account, or otherwise use SpaceRead. If you do not agree, do not use SpaceRead.

**Definitions.** "SpaceRead", "we" and "us" mean the SpaceRead website, its related services and the people who operate them. "Content" means anything submitted to SpaceRead, including reviews, ratings, replies, images, GIFs, files, file names, reports and requests.

**Services.** SpaceRead is a free service providing a library of student-shared study materials, reviews and ratings of professors at supported universities, and a course schedule planner.

**Our role.** SpaceRead is a platform that stores and displays content created by its users. We are not the author of that content, do not adopt it as our own statement and, to the fullest extent permitted by law, are not responsible for it. Moderating, organizing, aggregating or translating user content does not make us its author or publisher.

# Eligibility, accounts and privacy

**Eligibility.** SpaceRead is intended for current and former students of the universities it supports. By using SpaceRead, you confirm that:
- You are at least 18 years old if you submit content or hold an account.
- Your use of SpaceRead complies with all applicable laws and regulations.
- Your access to SpaceRead has not been suspended or terminated by us.

**Accounts.** If you create or hold an account, you must provide accurate information, including an email address that only you control (it can be used to reset your password), keep your sign-in credentials confidential and notify us of any unauthorized use. You are responsible for all activity under your account.

**Privacy Policy.** Our [Privacy Policy](/privacy) explains how we collect, use, share and retain information. By submitting content or creating or holding an account, you confirm that you have read it and consent to the processing it describes, including outside the UAE. You may withdraw consent as described in [Section 3.3](/privacy#3.3) of that policy.

# Study materials

**Permitted uploads.** The study materials library allows students to share student-created notes, summaries, study guides and other academic resources they have the right to share. You may upload only material that you created or that its owner has permitted you to share. Possession of a copy does not give you the right to share it; lecture slides, textbooks, exams, assignments and solutions generally belong to a professor, publisher or university.

**Uploader responsibilities.** You are solely responsible for the files you upload and for complying with your university's academic integrity policies. You must not upload unauthorized or leaked exams, answer keys or assessments, or use SpaceRead for academic dishonesty. For each file, you warrant that it:
- Does not infringe any copyright, trademark or other right.
- Does not contain confidential information or personal information about anyone, including in comments, hidden text and file metadata.
- Was not obtained through academic dishonesty, unauthorized access or a breach of confidentiality.
- Does not contain viruses, malware or other harmful code.
- Complies with UAE law and your university's rules.
We may report violations to the appropriate authorities where required or permitted by law.

**Use of files.** Files are provided for personal, non-commercial study only. You must not sell them, republish them or remove any attribution. You download and open files at your own risk.

**Review and removal.** We may scan and review files, and may refuse, hide or remove any file at our discretion. Publication does not mean a file is accurate, safe, lawful or approved by us. You can delete the files you uploaded to your account through SpaceRead, or request removal of a file by writing to contact@spaceread.net.

# Professor reviews and replies

**Purpose and scope.** Reviews allow students to share honest, constructive feedback about teaching based on their own first-hand experience as a student of the professor concerned. This section applies equally to reviews, ratings, replies, images and GIFs.

**Anonymity.** Reviews and replies are displayed without your real name. We collect technical information, including your IP address and browser details, which may be linked to your submissions and disclosed where the law requires or permits. See our [Privacy Policy](/privacy) for details.

**Permitted subjects.** Reviews may address teaching style, clarity and effectiveness; grading practices and fairness; accessibility, responsiveness and office hours; course difficulty and workload; and the overall student experience. Critical reviews are permitted provided they comply with [Section 4.4](#4.4).

**Prohibited content.** The following is strictly prohibited and may be removed without notice:
- Personal attacks, including those based on appearance, health, religion, nationality, ethnicity, gender or any other protected characteristic.
- Insults unrelated to academic conduct, and profanity, slurs or abusive language in any language.
- Accusations of crimes or misconduct, including bribery, exam leaking, sexual harassment and fraud (which should be reported to the university or competent authorities).
- Allegations of racism, ethnic bias, or favoritism based on nationality, gender or personal relationships.
- Allegations that a professor has manipulated their reviews or ratings.
- Statements of fact that are false or made without a reasonable basis.
- Information about a person's private or family life, contact details or location, and photos, recordings or private messages shared without permission.
- Threats or expressions of intent to harm.
- Spam, duplicate submissions and content that is not a genuine review.
- Reviews by professors of themselves or their colleagues, and reviews posted in exchange for payment or any benefit.

**Your legal responsibility.** You are solely responsible for the reviews and replies you post and for their legal consequences. Each time you post, you warrant that your statements are truthful, are based on your own experience and comply with these Terms. Insult and defamation committed online are criminal offenses under UAE law; you may be liable even if you believe your statement is true, and penalties may be greater where the statement concerns a public official.

**Moderation and no endorsement.** We may check reviews and replies before or after publication through automated tools, third-party services or human review, and may withhold them from publication. Reviews and ratings reflect only the opinions of users, not SpaceRead; publication does not mean we have verified, endorsed or adopted them.

**Editing and deletion.** Reviews cannot be edited after posting. You may delete your reviews and replies through SpaceRead or ask us to delete them. We may retain records of deleted content as described in the [Privacy Policy](/privacy#7.2).

# User conduct

**Prohibited conduct.** When using SpaceRead, you agree not to:
- Violate any applicable law or regulation, or assist anyone else in doing so.
- Submit content that is unlawful in the UAE, including content that insults a religion, disrespects the State, its leadership, symbols or institutions, incites hatred or strife, spreads false news or rumors, or harms public order, public morals, public health or national security.
- Submit defamatory, abusive, harassing, threatening, sexual, discriminatory, false, fabricated or misleading content.
- Submit content that sexualizes, exploits or endangers a child.
- Infringe the intellectual property, privacy or other rights of any person, or impersonate or misrepresent your affiliation with any person or entity.
- Manipulate ratings, including by submitting multiple reviews of the same professor or asking others to do so.
- Attempt to identify the author of a review or reply, or contact, pressure or retaliate against anyone because of one.
- Circumvent any limit, security measure or restriction we apply, or submit reports or complaints in bad faith.
- Upload malware or harmful code, attempt unauthorized access to SpaceRead's systems or data, or disrupt SpaceRead's operation.
- Use automated means to access SpaceRead or collect data from it without our prior written consent, other than standard search-engine indexing of public pages.
- Advertise, promote a product or service, or collect donations without our prior written consent and any license required by law.

# Content moderation

**Our right to act.** We may refuse, hide, remove or stop displaying any content at any time and without prior notice if we believe it violates these Terms or the law, may expose us or others to harm or liability, or is otherwise unsuitable for SpaceRead. We may also disable ratings, reviews or replies on any page at our discretion, and have no obligation to host or retain any content.

**No duty to monitor.** We are not obliged to monitor content and do not undertake to review all content or detect or remove every violation. Failure to act does not constitute approval and does not prevent us from acting later.

**Orders and authorities.** We comply with valid orders of courts and competent authorities, including orders to correct, remove, block, preserve or disclose content and records. We may report content or conduct to competent authorities (in particular threats and any sexual exploitation or endangerment of a child) without notice to you where permitted by law. Official requests and orders should be sent to contact@spaceread.net identifying the issuing authority, reference number and content concerned.

**Requests for reconsideration.** If your content is withheld, hidden or removed, or your access is restricted, you may contact contact@spaceread.net. We may review requests at our discretion where we can verify your connection to the content or decision, are not obliged to reinstate content or provide reasons, and our decision is final.

# Rights in content

**Your ownership.** You keep ownership of the content you submit. To the fullest extent permitted by law, you agree not to assert any moral rights against SpaceRead in connection with our hosting, formatting, conversion, translation, moderation or removal of your content.

**License to SpaceRead.** Each time you submit content, you grant us a non-exclusive, royalty-free license for that content on the following terms:
- Rights: to store, reproduce, convert, translate, display, distribute and make the content available to the public online, and to authorize our service providers to do so on our behalf.
- Purpose: to operate, promote, protect and improve SpaceRead.
- Place: worldwide.
- Duration: from the submission of the content until its removal from SpaceRead or, if it is not removed, for the full term of legal protection. After removal, the license continues only for retaining copies for the purposes described in the [Privacy Policy](/privacy#7).

**Your authority.** You warrant that you own the content you submit, or hold all permissions needed to submit it and grant this license, including the owner's written permission where required by law.

**SpaceRead and third-party marks.** The SpaceRead name, logo and design belong to SpaceRead or its licensors, and these Terms grant you no right to use them. SpaceRead's source code is provided under a separate open-source license, which these Terms do not limit. University names and logos belong to their respective owners and are used for identification only, without implying affiliation or endorsement.

# Complaints and removal requests

**Reporting and complaints.** Because SpaceRead hosts user-submitted content without verifying its accuracy, we rely on specific notices to identify potentially unlawful or infringing content. Anyone, whether or not they use SpaceRead, may report reviews or files using the tools on SpaceRead, or submit a complaint about any content (including replies) to contact@spaceread.net. A complaint that content is unlawful, false or breaches these Terms should include:
- Your name and email address.
- The page address and the specific content concerned.
- The grounds of your complaint and any supporting evidence.
[Section 9](/privacy#9) of the Privacy Policy sets out further options for listed professors.

**Copyright notices and counter-notices.** A notice claiming that content on SpaceRead infringes your copyright should be sent to contact@spaceread.net and include:
- Your full name and contact information.
- A description of the work claimed to be infringed and the specific location of the material on SpaceRead.
- A statement that you believe in good faith that the use is not authorized by the owner, its agent or the law.
- A statement that the information in the notice is accurate and that you are the owner or authorized to act on the owner's behalf.
We may require proof of ownership or authorization. If your content was removed due to a mistaken copyright notice, you may write to contact@spaceread.net explaining your entitlement to share it, and we may restore it at our discretion.

**Handling of complaints and no admission.** We review complaints within a reasonable time. We may require proof of identity or authority and additional information before acting, and are not obliged to act on incomplete, vague or bad-faith notices. We may hide content during review, remove content, or leave it in place if we find no violation. We do not adjudicate disputes of fact. Hiding, removing or restoring content, responding to a complaint, or complying with an order is not an admission of liability or that the content is unlawful, false or in breach of these Terms.

**Repeated violations and repeat submissions.** We may restrict or terminate the access of anyone who repeatedly infringes others' rights or breaches these Terms. Content removed for infringing another person's rights must not be submitted again.

**Confidentiality and preservation.** We do not disclose an author's identity or technical records to a complainant unless required by law or a competent authority, or reasonably necessary to establish or defend legal claims or prevent serious harm. We may preserve content and related records that are the subject of a complaint, claim, investigation or order, including after the content is removed or deleted by its author.

# Disclaimers and third-party services

**No warranties.** SPACEREAD IS PROVIDED FREE OF CHARGE, "AS IS" AND "AS AVAILABLE". To the fullest extent permitted by law, we disclaim all warranties, express or implied, including that:
- SpaceRead is fit for a particular purpose or non-infringing.
- Any content on SpaceRead is accurate, complete, reliable, lawful or up to date.
- SpaceRead will be uninterrupted, secure, or free of errors, viruses or other harmful components.
- Content you submit will be published, retained or remain available.

**Content, listings, planner and translations.** User content may be inaccurate, outdated or offensive; you are solely responsible for how you interpret and rely on it and should not base important academic decisions on SpaceRead alone. Professor, course and schedule details may be incomplete or out of date, and listing a professor, course or university does not imply their approval. The schedule planner is a planning aid only and does not register you for courses; you are responsible for confirming schedules and degree requirements with your university. Automated translations may contain errors, and the original text prevails.

**Third-party services and university data.** SpaceRead links to third-party websites and uses third-party services, some of which may display advertising. We do not control and are not responsible for them; your use of them is at your own risk and subject to their terms. Course and class information originates from the universities concerned, which are not responsible for its use on SpaceRead.

# Limitation of liability

**Liability that cannot be excluded.** Nothing in these Terms excludes or limits liability that cannot be excluded or limited under UAE law, including liability for fraud, gross fault or harmful acts. The rest of this section applies only to the extent permitted by law.

**Exclusions.** We are not liable for:
- User-submitted content or user conduct on or outside SpaceRead.
- Decisions made or academic outcomes resulting from reliance on SpaceRead.
- Removing, withholding or continuing to display content.
- Interruptions, errors or loss of content or data.
- Unauthorized access to SpaceRead or submitted information where we took reasonable security measures.
- Third-party services, websites or advertising.
- Events beyond our reasonable control, including network or provider failures, cyberattacks, government orders and natural disasters.
- Indirect or consequential loss, or loss of revenue, opportunity, reputation or goodwill.

**Limit of liability.** To the fullest extent permitted by law, and subject to [Section 10.1](#10.1), our total liability to you for all claims connected with SpaceRead or these Terms will not exceed AED 1,000.

**Protected persons.** This section also protects the people who operate, moderate, maintain and contribute to SpaceRead, who may rely on it directly.

**Disputes about content.** A dispute about content is between the person who submitted it and the person affected by it. To the fullest extent permitted by law, and subject to [Section 10.1](#10.1), you release SpaceRead, and the people who operate, moderate, maintain and contribute to it, from claims arising from such disputes.

# Indemnification

**Indemnity.** You agree to indemnify SpaceRead, and the people who operate, moderate, maintain and contribute to it, against losses, damages, costs and reasonable legal fees resulting from any claim, complaint, investigation or proceedings, to the extent arising from:
- Content that you submitted.
- Your violation of these Terms or of any law.
- Your violation of another person's rights, including intellectual property, privacy and reputation.
- Your use or misuse of SpaceRead.

**Limits.** This indemnity applies only to the extent permitted by law. It does not cover losses to the extent caused by our own fraud, gross fault or violation of the law.

**Conduct of claims.** We will notify you of the claim where practicable and lawful. We may assume sole control of our defense and settlement, and you agree to cooperate fully, including by providing the facts and evidence supporting your content. You may not settle any claim in a way that admits liability or imposes any obligation on SpaceRead without our prior written consent.

# Suspension and termination

**Termination by us.** We may restrict, suspend or terminate your access to all or part of SpaceRead at any time and without prior notice where permitted by law, including where you violate these Terms or the law, your conduct may harm SpaceRead or others, or technical, legal or operational reasons require it. We may also modify or discontinue SpaceRead, in whole or in part.

**Termination by you.** You may stop using SpaceRead at any time and may request deletion of your account by writing to contact@spaceread.net. Content you submitted may remain published after account deletion unless you delete it first or ask us to remove it.

**Survival.** Sections 2.3, 3.2, 3.3, 4.5, 6.3, 7, 8.3 to 8.5, 9, 10, 11, 12.2, 13 and 14 survive the end of your access.

# Governing law and disputes

**Governing law.** These Terms, and any dispute connected with them or with SpaceRead, are governed by the federal laws of the United Arab Emirates.

**Informal resolution.** To the extent permitted by law, before starting a legal claim against us, you agree to write to contact@spaceread.net and allow 30 days to resolve the dispute informally, except where urgent court relief is needed.

**Jurisdiction.** Any dispute not resolved informally is subject to the exclusive jurisdiction of the competent courts of the UAE.

# General terms

**Changes to these Terms.** We may update these Terms at any time. Updated Terms apply from the date posted on this page. They do not apply retroactively to events before that date, but they govern our ongoing hosting, moderation, preservation and removal of existing content from that date. Continued use of SpaceRead after an update constitutes acceptance of the updated Terms.

**Entire agreement.** These Terms and the Privacy Policy form the entire agreement between you and us regarding SpaceRead and supersede earlier versions from the date posted, without releasing any liability or indemnity obligation incurred under an earlier version.

**Severability.** If any provision of these Terms is held invalid or unenforceable, it applies to the extent permitted by law and the remaining provisions remain in force.

**No waiver.** Any failure or delay in enforcing a right under these Terms is not a waiver of that right.

**Assignment.** You may not transfer your rights or obligations under these Terms. We may transfer ours to any successor operator or entity operating SpaceRead.

**No third-party rights.** Except for the protected persons referred to in [Section 10.4](#10.4), [Section 10.5](#10.5) and [Section 11.1](#11.1), these Terms do not create any rights enforceable by any third party.

**Language.** These Terms are written in English. The English version prevails over any translation except where applicable law requires the Arabic version to prevail.

**Electronic agreement.** You agree that these Terms, your acceptance of them and our electronic records are admissible as evidence of our agreement.

**Contact.** Send questions, complaints, legal notices and violation reports to contact@spaceread.net.
`)
};
