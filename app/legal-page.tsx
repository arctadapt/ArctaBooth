import type { ReactNode } from "react"
import Link from "next/link"
import { Aperture, ArrowLeft } from "lucide-react"

export function LegalPage({title,summary,children}:{title:string;summary:string;children:ReactNode}) {
  return <main className="legal-page">
    <header className="legal-header"><Link href="/" className="legal-brand"><span className="brand-symbol"><Aperture className="h-5 w-5" aria-hidden="true"/></span><strong>ArctaBooth<span className="text-blue-600">.</span></strong></Link><Link href="/" className="legal-back"><ArrowLeft className="h-4 w-4" aria-hidden="true"/> Back to home</Link></header>
    <article className="legal-document"><div className="legal-intro"><span className="legal-kicker">ARCTABOOTH / LEGAL</span><h1>{title}</h1><p>{summary}</p><span className="legal-date">Last updated: December 16, 2026</span></div><div className="legal-body">{children}</div></article>
    <footer className="booth-legal-footer"><span>© 2026 ArctaBooth</span><nav aria-label="Legal"><Link href="/privacy">Privacy Policy</Link><Link href="/terms">Terms of Service</Link></nav></footer>
  </main>
}
export function SupportContact() {
  return <p>For privacy, deletion or service requests, contact the developer using the support address shown on the Google OAuth consent screen, or ask the operator who provided your booth session to contact the developer. You may also request a private support channel via the <a href="https://github.com/arctadapt/ArctaBooth/issues">project support page</a>. Do not post session links, photographs, email addresses or other personal information in public issues.</p>
}
