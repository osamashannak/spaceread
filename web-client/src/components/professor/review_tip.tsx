import styles from "../../styles/components/professor/review_tip.module.scss";

/** Points people who write their first review to the guidelines. Only a line of text, so it doesn't get in the way. */
export default function ReviewTip() {
    // The guidelines open in the same language.
    const inArabic = navigator.language.startsWith("ar");

    return (
        // The form ignores clicks on links.
        <p className={styles.tip} lang={inArabic ? "ar" : "en"} dir={inArabic ? "rtl" : "ltr"}
           onClick={(event) => event.stopPropagation()}>
            {inArabic ? "ألقِ نظرة سريعة على " : "Take a quick look at our "}
            <a href="/guidelines" target="_blank">{inArabic ? "إرشادات المجتمع" : "Community Guidelines"}</a>
            {inArabic ? " قبل النشر" : " before you post"}
        </p>
    );
}
