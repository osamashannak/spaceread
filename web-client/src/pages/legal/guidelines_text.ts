import type {GuidelineSceneName} from "../../components/guideline_scene.tsx";

// The Community Guidelines are part of the Terms of Service, so a rule that is changed here should still agree with
// "Rules" and "Your content" in terms_text.ts. Say why a rule helps before what it asks for.

export const communityGuidelines = {
    path: "/guidelines",
    title: "Community Guidelines",
    description: "How to write reviews that help other students, and share study files, on SpaceRead."
};

export type GuidelineLanguage = "english" | "arabic";

export interface GuidelineText {
    title: string;
    text: string;
    list?: { label: string, items: string[] };
    more?: string;
}

/**
 * Both languages have the same rules, so change them together. The Arabic isn't a translation of the English sentences:
 * write it the way it would be said in Arabic, with the words that universities in the UAE use, like "المساق".
 */
export interface Guideline extends Record<GuidelineLanguage, GuidelineText> {
    picture: GuidelineSceneName;
}

export const guidelines: Guideline[] = [
    {
        picture: "review",
        english: {
            title: "Review the class, not the person",
            text: "Loved it or struggled through it, your experience is worth sharing. Tell people about the teaching, grading, workload and exams. Criticism is welcome, and it helps most when you explain what went wrong.",
            list: {
                label: "Please keep it respectful, in any language. We remove:",
                items: [
                    "Insults, swearing, slurs and threats",
                    "Hateful or sexual content",
                    "Comments about someone's looks, health, religion, nationality, ethnicity, gender or personal life"
                ]
            },
            more: "You can't edit a review after posting it, but you can delete it at any time."
        },
        arabic: {
            title: "قيّم التدريس، لا الشخص",
            text: "سواء أعجبك المساق أم أتعبك، فرأيك يهمّ من سيسجّل فيه بعدك. اكتب عن الشرح والتصحيح وكثرة الواجبات وصعوبة الامتحانات. والنقد مرحّب به مهما كان صريحًا، وكلما وضّحت أسبابه زادت فائدته.",
            list: {
                label: "لكن الاحترام واجب، بأي لغة كتبت. ولهذا نحذف كل ما فيه:",
                items: [
                    "شتائم أو إهانات أو ألفاظ بذيئة أو تهديد",
                    "عبارات عنصرية أو مهينة لفئة من الناس، أو تحريض على الكراهية",
                    "محتوى جنسي",
                    "كلام عن مظهر الشخص أو صحته أو دينه أو جنسيته أو عرقه أو حياته الخاصة، أو عن كونه رجلًا أو امرأة"
                ]
            },
            more: "وتذكّر أن التقييم لا يُعدَّل بعد نشره، لكن بإمكانك حذفه متى أردت."
        }
    },
    {
        picture: "pencil",
        english: {
            title: "Share your own experience",
            text: "The best reviews come from people who were in the room. Write one review per professor, about a class you took with them, and stick to what you saw yourself and could back up.",
            list: {
                label: "To keep reviews fair and useful, we remove:",
                items: [
                    "Rumors, and claims that can't be backed up",
                    "Reviews that say nothing about the class, like a dot or just emojis",
                    "Questions about a professor or course. Reply to a review to ask its writer instead",
                    "Spam and off-topic posts",
                    "Fake, paid or duplicate reviews",
                    "Reviews of yourself or a colleague",
                    "Attempts to push a rating up or down, including by asking others to"
                ]
            }
        },
        arabic: {
            title: "اكتب ما عشته بنفسك",
            text: "التقييم شهادة، فلا تكتبه إلا عن مساق درسته فعلًا مع الدكتور. احكِ ما رأيته بنفسك وتستطيع إثباته، لا ما سمعته من غيرك، واكتفِ بتقييم واحد لكل دكتور.",
            list: {
                label: "وحتى تبقى التقييمات نزيهة ومفيدة، نحذف:",
                items: [
                    "الإشاعات وكل ما لا دليل عليه",
                    "التقييمات التي لا تقول شيئًا عن المساق، كنقطة أو رموز تعبيرية فقط",
                    "الأسئلة عن الدكتور أو المساق، فمكانها في الردود، حيث يمكنك أن تسأل صاحب التقييم مباشرة",
                    "التقييمات الوهمية أو المدفوعة أو المكررة",
                    "تقييم الدكتور لنفسه أو لزملائه",
                    "محاولات رفع تقييم أحد أو خفضه، ومنها حثّ الآخرين على ذلك",
                    "الرسائل المزعجة، وكل ما هو خارج الموضوع"
                ]
            }
        }
    },
    {
        picture: "accusation",
        english: {
            title: "Keep accusations out of reviews",
            text: "A review is about what a class was like. It isn't the place to accuse someone of wrongdoing, even if you're sure about it.",
            list: {
                label: "We remove:",
                items: [
                    "Accusations of bribery, leaking exams, fraud, harassment or any other misconduct",
                    "Claims that a professor is racist, biased or shows favoritism",
                    "Claims that a professor manipulates their reviews or ratings"
                ]
            },
            more: "You can report serious concerns to your university or the police."
        },
        arabic: {
            title: "لا مكان للاتهامات في التقييمات",
            text: "التقييم يصف المساق وطريقة تدريسه، ولا يصلح لتوجيه الاتهامات إلى أحد، حتى لو كنت واثقًا من صحتها.",
            list: {
                label: "ولهذا نحذف أي كلام:",
                items: [
                    "يتهم أحدًا بالرشوة أو الاحتيال أو تسريب الامتحانات أو التحرش أو المضايقة أو غيرها من المخالفات",
                    "يصف الدكتور بالعنصرية أو التحيّز أو المحاباة",
                    "يزعم أن الدكتور يتلاعب بتقييماته"
                ]
            },
            more: "أما الأمور الخطيرة، فيمكنك إبلاغ جامعتك أو الشرطة بها."
        }
    },
    {
        picture: "lock",
        english: {
            title: "Protect everyone's privacy",
            text: "Reviews and replies are anonymous, and that's what makes it possible to be honest. Help us keep it that way for everyone.",
            list: {
                label: "Please don't:",
                items: [
                    "Try to find out who wrote a review or reply",
                    "Contact, pressure or retaliate against anyone over one",
                    "Post private contact details, even your own, or anyone's location or family information",
                    "Share photos, recordings or messages without permission"
                ]
            }
        },
        arabic: {
            title: "خصوصية الجميع أمانة",
            text: "تظهر التقييمات والردود هنا من دون أسماء أصحابها، وهذا ما يشجّعهم على الصراحة. فساعدنا على أن تبقى كذلك.",
            list: {
                label: "ونرجو منك:",
                items: [
                    "ألا تحاول معرفة صاحب أي تقييم أو رد",
                    "ألا تتواصل مع أحد أو تضغط عليه أو تنتقم منه بسبب تقييم أو رد",
                    "ألا تنشر أرقام هواتف أو حسابات خاصة، حتى لو كانت لك، ولا عناوين الناس أو أماكن وجودهم أو شيئًا عن عائلاتهم",
                    "ألا تنشر صورة أو تسجيلًا أو محادثة من دون إذن"
                ]
            }
        }
    },
    {
        picture: "folder",
        english: {
            title: "Share files you have the right to share",
            text: "Your notes might be exactly what someone needs the night before an exam. Upload your own notes, summaries and study guides, or anything you have permission to share. Having a copy of a file doesn't mean you have permission.",
            list: {
                label: "Please don't upload:",
                items: [
                    "Slides, textbooks, exams, quizzes, assignments or solutions without permission",
                    "Leaked exams, answer keys, or anything that breaks your university's academic integrity rules",
                    "Files with personal information, including in comments, hidden text or document properties",
                    "Harmful files"
                ]
            },
            more: "Files you download are for your own study. Please don't sell or republish them, or remove the author's name."
        },
        arabic: {
            title: "شارك ما يحق لك نشره",
            text: "ملخّصك قد ينقذ زميلًا ليلة الامتحان، فلا تبخل به. ارفع ما أعددته بنفسك من ملخصات وملاحظات وشروح، أو ما لديك إذن بنشره. ومجرد وجود الملف عندك لا يعطيك الحق في نشره.",
            list: {
                label: "ونرجو ألا ترفع:",
                items: [
                    "شرائح المحاضرات والكتب والامتحانات والاختبارات القصيرة والواجبات وحلولها، ما لم يكن لديك إذن بنشرها",
                    "الامتحانات المسرّبة ونماذج الإجابات، وكل ما يخالف قواعد النزاهة الأكاديمية في جامعتك",
                    "الملفات التي تكشف معلومات شخصية، ولو في التعليقات أو النصوص المخفية أو خصائص الملف",
                    "الملفات الضارة أو المصابة بالفيروسات"
                ]
            },
            more: "وما تنزّله من ملفات فهو لدراستك أنت، لا للبيع ولا لإعادة النشر. ونرجو أن تُبقي اسم صاحبه عليه."
        }
    },
    {
        picture: "flag",
        english: {
            title: "Tell us when something is wrong",
            text: "You can report any review, reply or file. Reports are most helpful when they're about a real problem, so please don't send false reports or complaints.",
            more: "We use automated checks and human moderators, and may hide or remove content or restrict access when needed. If you think we made a mistake, or you have a copyright or privacy concern, email contact@spaceread.net."
        },
        arabic: {
            title: "رأيت مخالفة؟ أخبرنا",
            text: "بإمكانك الإبلاغ عن أي تقييم أو رد أو ملف. ونرجو ألا تفعل ذلك إلا عند وجود مشكلة حقيقية، فالبلاغات والشكاوى الكاذبة تشغلنا عمّا يستحق المتابعة.",
            more: "نعتمد في مراجعة المحتوى على أدوات آلية وعلى مشرفينا، وقد نخفي أي محتوى أو نحذفه أو نقيّد الوصول إلى الموقع متى دعت الحاجة. وإن رأيت أننا أخطأنا، أو كان لديك ما يتعلق بحقوق النشر أو الخصوصية، فراسلنا على contact@spaceread.net."
        }
    }
];

/** The rest of the page. Links are written as [text](address). */
export const pageText = {
    english: {
        title: communityGuidelines.title,
        intro: "Every semester, students come to SpaceRead to choose their classes and study for them. These guidelines help us keep it honest, respectful and useful for whoever comes next.",
        scroll: "Scroll down",
        smallPrint: "These guidelines are part of our [Terms of Service](/terms-of-service) and apply to reviews, ratings, replies, images, GIFs and uploaded files. Our [Privacy Policy](/privacy) explains how we handle your information. Last updated January 1, 2027."
    },
    arabic: {
        title: "إرشادات المجتمع",
        intro: "قبل كل فصل، يرجع الطلبة إلى SpaceRead ليختاروا مساقاتهم، ويستفيدوا من ملخصات من سبقهم. وقد وضعنا هذه الإرشادات ليبقى ما يجدونه هنا صادقًا ومفيدًا، ولا يسيء إلى أحد.",
        scroll: "مرّر للأسفل",
        smallPrint: "هذه الإرشادات جزء من [شروط الخدمة](/terms-of-service)، وتسري على كل ما يُنشر في الموقع من تقييمات وردود وصور وصور متحركة (GIF) وملفات. ولمعرفة كيف نتعامل مع معلوماتك، اطّلع على [سياسة الخصوصية](/privacy). آخر تحديث: 1\u00a0يناير\u00a02027."
    }
} satisfies Record<GuidelineLanguage, object>;
