import { EmptyState } from "./States";
import { TopBar } from "./TopBar";

/** Pages the sidebar links to that the next update fills in. */
export function ComingNext({ title }: { title: string }) {
  return (
    <>
      <TopBar title={title} />
      <EmptyState
        title="Coming in the next update"
        help="This page is not ready yet."
      />
    </>
  );
}
