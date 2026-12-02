import Link from "next/link";
import { notFound } from "next/navigation";
import { demoCore } from "../../../lib/demo-core";
import { formatDateTime } from "../../../lib/format";

export const dynamic = "force-dynamic";

/**
 * Demo mode's Source viewer: the synthetic email a fact came from. The core
 * only returns emails that a stored fact came from. The body is shown as
 * plain text, so links and markup inside it stay inert.
 */
export default async function SourcePage({ params }: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await params;
  const email = await (await demoCore()).source(messageId);
  if (!email) notFound();

  return (
    <main className="page">
      <Link href="/" className="small">
        ← Back to orders
      </Link>
      <article className="card email">
        <p className="small muted">Synthetic email (Demo mode). In Personal mode this link opens the email in Gmail.</p>
        <h1 className="email-subject">{email.subject}</h1>
        <dl className="email-meta">
          <dt>From</dt>
          <dd>{email.from}</dd>
          <dt>Received</dt>
          <dd>{formatDateTime(email.receivedAt)}</dd>
        </dl>
        <pre className="email-body">{email.body}</pre>
      </article>
    </main>
  );
}
