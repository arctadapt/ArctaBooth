import { NextRequest, NextResponse } from "next/server"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"

export const runtime = "nodejs"
export const maxDuration = 60

type FolderGrant = { sessionId: string; folderId: string; expires: number }
const sessionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const folderPattern = /^[a-zA-Z0-9_-]+$/
const fileType = /^(image\/(png|jpeg|webp|gif)|video\/(webm|mp4))$/

function sign(payload: string) {
  return createHmac("sha256", process.env.GOOGLE_CLIENT_SECRET!).update("arctabooth-folder-v1:" + payload).digest("base64url")
}
function issueGrant(grant: FolderGrant) {
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url")
  return payload + "." + sign(payload)
}
function verifyGrant(value: unknown, sessionId: string): FolderGrant | null {
  if (typeof value !== "string" || value.length > 2048) return null
  const parts = value.split(".")
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  const actual = Buffer.from(signature)
  const expected = Buffer.from(sign(payload))
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  try {
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString()) as FolderGrant
    if (grant.sessionId !== sessionId || !folderPattern.test(grant.folderId) || !Number.isFinite(grant.expires) || grant.expires < Date.now()) return null
    return grant
  } catch { return null }
}

let cachedAccess: {token:string;expires:number} | undefined
async function driveToken(signal: AbortSignal) {
  if (cachedAccess && cachedAccess.expires > Date.now()) return cachedAccess.token
  const form = new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID!,client_secret:process.env.GOOGLE_CLIENT_SECRET!,refresh_token:process.env.GOOGLE_REFRESH_TOKEN!,grant_type:"refresh_token"})
  const response = await fetch("https://oauth2.googleapis.com/token", {method:"POST",body:form,cache:"no-store",signal})
  const data = await response.json()
  if (!response.ok || !data.access_token) throw new Error("Autentikasi Google Drive gagal. Periksa refresh token.")
  const token = data.access_token as string
  const expiresIn = Number(data.expires_in)
  if (Number.isFinite(expiresIn) && expiresIn > 120) cachedAccess = {token,expires:Date.now()+(expiresIn-90)*1000}
  return token
}
async function driveJson(url: string, token: string, method: string, body: unknown, signal: AbortSignal) {
  const response = await fetch(url, {method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal,cache:"no-store"})
  const data = await response.json().catch(()=>({}))
  if (!response.ok) throw new Error("Google Drive: " + (data.error?.message || response.status))
  return data
}

async function transferFile(item: {name: string; url: string; type: string}, folderId: string, sessionId: string, token: string, signal: AbortSignal) {
  const fileKey = createHash("sha256").update(item.name + "\n" + item.url).digest("hex")
  // An earlier request may have completed just before the browser timed out.
  const q = "'" + folderId + "' in parents and trashed = false and appProperties has { key='arctaFile' and value='" + fileKey + "' }"
  const existing = await driveJson("https://www.googleapis.com/drive/v3/files?" + new URLSearchParams({q,fields:"files(id)",pageSize:"1"}),token,"GET",undefined,signal)
  if (existing.files?.length) return
  const source = await fetch(item.url, {signal,redirect:"error"})
  if (!source.ok || !source.body) throw new Error("Gagal mengambil file hasil sesi.")
  const boundary = "arctabooth_" + sessionId.replaceAll("-","")
  const metadata = JSON.stringify({name:item.name,parents:[folderId],appProperties:{arctaFile:fileKey}})
  const prefix = new TextEncoder().encode("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+metadata+"\r\n--"+boundary+"\r\nContent-Type: "+item.type+"\r\n\r\n")
  const suffix = new TextEncoder().encode("\r\n--"+boundary+"--")
  const reader = source.body.getReader()
  let first = true
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (first) { first = false; controller.enqueue(prefix); return }
      const {done,value} = await reader.read()
      if (done) { controller.enqueue(suffix); controller.close(); reader.releaseLock() }
      else controller.enqueue(value)
    },
    async cancel(reason) { await reader.cancel(reason).catch(()=>{}); try { reader.releaseLock() } catch {} }
  })
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"multipart/related; boundary="+boundary},body:stream,duplex:"half",signal} as RequestInit & {duplex:string})
  if (!response.ok) {
    const details = await response.json().catch(()=>({}))
    throw new Error("Upload Google Drive gagal: " + (details.error?.message || response.status))
  }
  await response.json()
}

export async function POST(request: NextRequest) {
  try {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REFRESH_TOKEN || !process.env.GOOGLE_DRIVE_PARENT_FOLDER_ID) return NextResponse.json({error:"Google Drive belum dikonfigurasi."},{status:503})
    const {action,sessionId,grant,media} = await request.json()
    if (typeof sessionId !== "string" || !sessionPattern.test(sessionId)) return NextResponse.json({error:"Data sesi tidak valid."},{status:400})
    const signal = AbortSignal.timeout(49000)
    if (action === "init") {
      const token = await driveToken(signal)
      const folder = await driveJson("https://www.googleapis.com/drive/v3/files?fields=id",token,"POST",{name:"ArctaBooth-"+sessionId,mimeType:"application/vnd.google-apps.folder",parents:[process.env.GOOGLE_DRIVE_PARENT_FOLDER_ID]},signal)
      if (typeof folder.id !== "string" || !folderPattern.test(folder.id)) throw new Error("Folder Google Drive gagal dibuat.")
      return NextResponse.json({grant:issueGrant({sessionId,folderId:folder.id,expires:Date.now()+2*60*60*1000})})
    }
    const verified = verifyGrant(grant,sessionId)
    if (!verified) return NextResponse.json({error:"Sesi penyimpanan tidak valid atau kedaluwarsa."},{status:400})
    if (action === "transfer") {
      if (!media || typeof media.name !== "string" || typeof media.url !== "string" || typeof media.type !== "string" || !fileType.test(media.type)) return NextResponse.json({error:"File tidak valid."},{status:400})
      const url = new URL(media.url)
      if (url.protocol !== "https:" || !url.hostname.endsWith(".public.blob.vercel-storage.com") || !url.pathname.startsWith("/sessions/"+sessionId+"/") || url.username || url.password) return NextResponse.json({error:"Alamat file tidak valid."},{status:400})
      const token = await driveToken(signal)
      await transferFile({name:media.name.slice(0,120),url:url.toString(),type:media.type},verified.folderId,sessionId,token,signal)
      return NextResponse.json({success:true})
    }
    if (action === "finish") {
      const token = await driveToken(signal)
      await driveJson("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(verified.folderId)+"/permissions?fields=id",token,"POST",{type:"anyone",role:"reader"},signal)
      return NextResponse.json({id:sessionId,shareUrl:"https://drive.google.com/drive/folders/"+verified.folderId})
    }
    return NextResponse.json({error:"Tahap penyimpanan tidak valid."},{status:400})
  } catch (error) {
    console.error("Session storage failed",error instanceof Error?error.message:"Unknown error")
    const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    return NextResponse.json({error:timeout?"Transfer file melebihi batas waktu. Coba lagi.":error instanceof Error?error.message:"Gagal menyimpan sesi ke Google Drive."},{status:timeout?504:500})
  }
}
