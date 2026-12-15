import {GIFEncoder,quantize,applyPalette} from "gifenc"

const scope=self as unknown as {onmessage:((event:MessageEvent<{frames:string[];delay:number}>)=>void)|null;postMessage:(value:unknown)=>void}
scope.onmessage=async event=>{
  try{
    const {frames,delay}=event.data
    const size=320
    const canvas=new OffscreenCanvas(size,size)
    const ctx=canvas.getContext("2d",{willReadFrequently:true})
    if(!ctx)throw new Error("OffscreenCanvas tidak tersedia.")
    const encoder=GIFEncoder()
    for(const src of frames){
      const bitmap=await createImageBitmap(await (await fetch(src)).blob())
      try{
        const scale=Math.max(size/bitmap.width,size/bitmap.height)
        const w=bitmap.width*scale,h=bitmap.height*scale
        ctx.fillStyle="#fff";ctx.fillRect(0,0,size,size)
        ctx.drawImage(bitmap,(size-w)/2,(size-h)/2,w,h)
        const pixels=ctx.getImageData(0,0,size,size).data
        const palette=quantize(pixels,96)
        encoder.writeFrame(applyPalette(pixels,palette),size,size,{palette,delay})
      }finally{bitmap.close()}
    }
    encoder.finish()
    scope.postMessage({blob:new Blob([encoder.bytes()],{type:"image/gif"})})
  }catch(error){scope.postMessage({error:error instanceof Error?error.message:"Gagal membuat GIF."})}
}
