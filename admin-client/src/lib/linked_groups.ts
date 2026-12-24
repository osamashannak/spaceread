export type LinkedGroup<P, I> = {
    key: string;
    pairs: P[];
    /** Newest first. */
    items: I[];
    score: number;
    spanSeconds: number;
};

export type GroupSort = "recent" | "likely" | "largest";

export const groupSorts = [{value: "recent", label: "Newest first"}, {value: "likely", label: "Most likely first"}, {value: "largest", label: "Largest first"}] as const;

/**
 * Joins matches that share something into groups, so three reviews from one
 * person show as one group instead of three pairs.
 */
export function linkPairs<P extends { suspicion_score: number }, I extends { created_at: string }>(
    pairs: P[],
    membersOf: (pair: P) => [I, I],
    keyOf: (item: I) => string,
): LinkedGroup<P, I>[] {
    const parents = new Map<string, string>();
    const items = new Map<string, I>();

    function find(key: string): string {
        const parent = parents.get(key) ?? key;
        if (parent === key) return key;
        const root = find(parent);
        parents.set(key, root);
        return root;
    }

    for (const pair of pairs) {
        const members = membersOf(pair);
        for (const item of members) items.set(keyOf(item), item);
        const [first, second] = members.map(item => find(keyOf(item)));
        if (first !== second) parents.set(second, first);
    }

    const groups = new Map<string, { pairs: P[]; keys: Set<string> }>();
    for (const pair of pairs) {
        const members = membersOf(pair).map(keyOf);
        const root = find(members[0]);
        const group = groups.get(root) ?? {pairs: [], keys: new Set<string>()};
        group.pairs.push(pair);
        members.forEach(key => group.keys.add(key));
        groups.set(root, group);
    }

    return [...groups.values()].map(({pairs: matched, keys}) => {
        const members = [...keys].map(key => items.get(key)!).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || keyOf(b).localeCompare(keyOf(a)));
        return {
            key: [...keys].sort().join("|"),
            pairs: matched,
            items: members,
            score: Math.max(...matched.map(pair => pair.suspicion_score)),
            spanSeconds: (Date.parse(members[0].created_at) - Date.parse(members[members.length - 1].created_at)) / 1000,
        };
    });
}

export function sortGroups<P, I extends { created_at: string }>(groups: LinkedGroup<P, I>[], sort: GroupSort) {
    const newest = (group: LinkedGroup<P, I>) => Date.parse(group.items[0].created_at);
    return [...groups].sort((a, b) =>
        (sort === "likely" ? b.score - a.score : sort === "largest" ? b.items.length - a.items.length : 0) || newest(b) - newest(a) || a.key.localeCompare(b.key));
}
