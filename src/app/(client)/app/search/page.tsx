import { Suspense } from "react";
import AdvancedSearchView from "@/features/search/AdvancedSearchView";
import { Skeleton } from "@/components/ui/primitives";

export default function SearchPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-none" />}>
      <AdvancedSearchView />
    </Suspense>
  );
}
