import reviewStyles from "../../styles/components/professor/review.module.scss";
import Skeleton from "react-loading-skeleton";


export default function ReviewSkeleton() {
    return (
        <article className={reviewStyles.review}>
            <div className={reviewStyles.reviewTop}>
                <div style={{width: "180px"}}><Skeleton/></div>
                <div style={{width: "50px"}}><Skeleton/></div>
            </div>
            <div className={reviewStyles.courseDetails}>
                <div style={{width: "140px"}}><Skeleton/></div>
            </div>
            <div className={reviewStyles.reviewBody}>
                <p dir={"auto"}><Skeleton count={3}/></p>
            </div>
        </article>
    )
}
