import Skeleton from "react-loading-skeleton";

// A loading box in place of a name. When the name is known from before a refresh, the box takes up exactly the
// room the name will, also when that is two lines, so nothing below moves once it loads.
export default function TextSkeleton({text, width}: { text?: string, width: number }) {
    if (!text) return <span style={{display: "block", width}}><Skeleton/></span>;

    return (
        <span style={{display: "block", position: "relative", width: "fit-content"}}>
            <span style={{visibility: "hidden"}}>{text}</span>
            <span style={{borderRadius: 8, inset: 0, overflow: "hidden", position: "absolute"}}><Skeleton height="100%"/></span>
        </span>
    );
}
