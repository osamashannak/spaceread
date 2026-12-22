import card from "../../styles/components/professor/review_card.module.scss";
import Skeleton from "react-loading-skeleton";


export default function ReviewSkeleton() {
    return (
        <div className={card.card} aria-hidden="true">
            <div className={card.course} style={{width: "190px"}}><Skeleton containerClassName={card.about} height={18}/></div>
            <div className={card.verdict} style={{width: "150px"}}><Skeleton containerClassName={card.about}/></div>
            <div className={card.body}><p><Skeleton count={2}/></p></div>
        </div>
    )
}
