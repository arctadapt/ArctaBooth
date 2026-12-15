import type { Metadata } from "next"
import Link from "next/link"
import { LegalPage, SupportContact } from "../legal-page"

export const metadata: Metadata = {title:"Terms of Service | ArctaBooth",description:"Terms for using the ArctaBooth online photobooth."}

export default function Terms() {
  return <LegalPage title="Terms of Service" summary="Guidelines for using ArctaBooth and retrieving your session memories.">
    <section><h2>1. Service</h2><p>ArctaBooth provides a browser-based photobooth experience with photo capture, templates, photo-strip composition and optional GIF, video, QR and email delivery. Features depend on browser support, camera permission, network availability and configured storage and email services.</p></section>
    <section><h2>2. Your responsibilities</h2><p>Use ArctaBooth lawfully and respectfully. Capture, upload and share only media for which you have the necessary permissions. Obtain the consent of people appearing in your session, and appropriate parent or guardian permission where required. Do not use the service to harass others, distribute illegal content, infringe rights, upload malicious files, interfere with service availability or access another person's session without permission.</p></section>
    <section><h2>3. Ownership and processing</h2><p>You retain any rights you have in your submitted media. By using the capture and delivery features, you authorize the processing and storage reasonably necessary to create and deliver your session results. This does not grant ArctaBooth ownership of your photographs or permission to use them for unrelated purposes. You are responsible for rights to custom templates and other material you supply.</p></section>
    <section><h2>4. Retrieval and public links</h2><p>A QR code or email may provide access to your Google Drive session folder as soon as its sharing link is available. Some files may still be processing. Keep the booth page open until the media status confirms completion. The storage workflow also uses public Vercel Blob links. Anyone with a valid public link may be able to access the relevant media. Share links only with intended recipients and download any files you wish to keep. Email delivery is optional and may be restricted by the configured sender or provider.</p></section>
    <section><h2>5. Availability</h2><p>The service is provided on an available basis. Camera access, media generation, upload or delivery can fail or be interrupted. GIFs or video may be unavailable even if photos are successfully saved. There is no guaranteed permanent storage or delivery time. Keep your own copies of important media.</p></section>
    <section><h2>6. Privacy and third-party services</h2><p>See the <Link href="/privacy">Privacy Policy</Link> for how data is handled, the role of storage and email providers, and how to request deletion. Third-party services are also subject to their own terms and policies.</p></section>
    <section><h2>7. Changes and limitations</h2><p>Features and these terms may change. The service does not exclude rights or remedies that cannot lawfully be excluded under applicable consumer or privacy law. If you disagree with the terms, you can choose not to use the service.</p></section>
    <section><h2>8. Contact</h2><SupportContact/></section>
  </LegalPage>
}
