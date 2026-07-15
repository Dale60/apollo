/* /factory — the Content Factory. Server shell: reads ?topic=&kind= query
   params (used by Oracle and Astros to queue drafts) and hands off to the
   interactive client. */

import FactoryClient from "./FactoryClient";

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string | string[]; kind?: string | string[] }>;
}) {
  const { topic, kind } = await searchParams;
  return <FactoryClient initialTopic={first(topic)} initialKind={first(kind)} />;
}
