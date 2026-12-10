// Procedural mock pixels only; no real SVG renderer is executed in Node.
import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync,gunzipSync } from "node:zlib";
import { build } from "esbuild";
import { build as viteBuild } from "vite";
import path from "node:path";
import { makeSvgStripWorker,buildSvgStripWorker } from "../scripts/lib/svg-strip-worker-recipe.mjs";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";
const archive = file => readArchivedGitSource("edd56842b13aef554bf3283c967c1cbef3871350", file);
async function buildArchivedViteWriter(runtime) {
  const root = process.cwd().replaceAll("\\", "/"), entry = "\0svg-strip-writer-replay";
  const writer = "workers/direct-file-writer.worker.ts";
  const allowed = new Set([writer, "workers/direct-writer-protocol.ts", "lib/resource-limits.ts"]);
  const archivedInputPlugin = () => ({
    name: "historical-svg-writer",
    enforce: "pre",
    resolveId(id) { if (id === "svg-strip-writer-replay") return entry; },
    load(id) {
      if (id === entry) return "import asset from " + JSON.stringify(root + "/" + writer + "?worker&url") + "; console.log(asset);";
      const file = id.replaceAll("\\", "/");
      if (!file.startsWith(root + "/") || !file.endsWith(".ts")) return;
      const relative = file.slice(root.length + 1);
      assert.ok(allowed.has(relative), "Unexpected dependency in the pinned writer: " + relative);
      return archive(relative).toString("utf8");
    },
  });
  const outputs = await viteBuild({
    configFile: false, root, logLevel: "silent", cacheDir: path.join(runtime.directory, "vite-cache"),
    plugins: [archivedInputPlugin()], worker: { plugins: () => [archivedInputPlugin()] },
    build: { write: false, assetsInlineLimit: 0, rollupOptions: { input: "svg-strip-writer-replay" } },
  });
  const resources = (Array.isArray(outputs) ? outputs : [outputs]).flatMap(result => result.output);
  const [writerAsset, ...otherWriters] = resources.filter(item => item.fileName === "assets/direct-file-writer.worker-Cd6e6fgR.js");
  assert.ok(writerAsset && !otherWriters.length);
  return { url: "/" + writerAsset.fileName, bytes: Buffer.from(writerAsset.type === "chunk" ? writerAsset.code : writerAsset.source) };
}
const bundle=await build({stdin:{contents:'export * from "./lib/private-svg-strip-pilot.ts";',loader:"ts",resolveDir:process.cwd()},bundle:true,platform:"node",format:"esm",write:false});
const {runPrivateSvgStripPilot,svgStripPilotObservation,demultiplySvgRgba}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
function decodePng(parts,width,height){
  const png=Buffer.concat(parts), idat=[];
  for(let offset=8;offset<png.length;){const size=png.readUInt32BE(offset);if(png.toString("ascii",offset+4,offset+8)==="IDAT")idat.push(png.subarray(offset+8,offset+8+size));offset+=size+12;}
  const raw=inflateSync(Buffer.concat(idat)), out=Buffer.alloc(width*height*4), rowBytes=width*4;
  assert.equal(raw.length,(rowBytes+1)*height);
  for(let row=0;row<height;row++){assert.equal(raw[row*(rowBytes+1)],1);for(let col=0;col<rowBytes;col++)out[row*rowBytes+col]=raw[row*(rowBytes+1)+col+1]+(col<4?0:out[row*rowBytes+col-4]);}
  return out;
}
test("alpha conversion preserves opaque/transparent cases and pinned rounding examples",()=>{
  const pixels=new Uint8Array([2,3,5,40,153,99,54,180,10,20,30,255,0,0,0,0,1,1,1,2]);
  demultiplySvgRgba(pixels);assert.deepEqual([...pixels],[13,19,32,40,217,140,77,180,10,20,30,255,0,0,0,0,128,128,128,2]);
  assert.throws(()=>demultiplySvgRgba(new Uint8Array(3)),/Complete RGBA/);
});
test("pinned f64 demultiplication must not be replaced with different rational rounding",()=>{
  let pairs=0,differences=0;
  for(let alpha=0;alpha<=255;alpha++)for(let channel=0;channel<=alpha;channel++){
    const pixel=new Uint8Array([channel,channel,channel,alpha]);demultiplySvgRgba(pixel);pairs++;
    const rational=alpha===0?0:Math.floor((channel*510+alpha)/(2*alpha));
    if(pixel[0]!==rational)differences++;
    assert.equal(pixel[0],pixel[1]);assert.equal(pixel[1],pixel[2]);assert.equal(pixel[3],alpha);
  }
  assert.equal(pairs,32896);assert.equal(differences,38);
  const edge=new Uint8Array([11,33,55,66,7,35,63,70]);demultiplySvgRgba(edge);
  assert.deepEqual([...edge],[42,127,212,66,25,127,229,70]);
});
test("private viewport prototype emits every central row exactly once, frees native mocks and never keeps a full image",{timeout:10000},async()=>{
  const width=16,height=200,parts=[],observation=svgStripPilotObservation();let boxReleased=0,live=0,peakLive=0,rasterized=0;
  const boxes=[],box={x:0,y:0,width,height,free(){boxReleased++;}}, pixel=(x,y)=>[x%128,y%128,(x+y)%128,128];
  const renderer={getBBox(){return box;},cropByBBox(value){assert.equal(value,box);boxes.push({...value});},render(){
    live++;peakLive=Math.max(peakLive,live);const y=box.y,h=box.height;
    return{width,height:h,get pixels(){const rgba=new Uint8Array(width*h*4);for(let row=0;row<h;row++)for(let x=0;x<width;x++)rgba.set(pixel(x,y+row),(row*width+x)*4);return rgba;},free(){live--;}};
  }};
  let lastRows=0;
  let current=0,peak=0,observations=0;
  await runPrivateSvgStripPilot({renderer,width,height,observation,assertActive(){},async write(bytes){assert.ok(current>0);parts.push(Buffer.from(bytes));},onRows(rows){assert.ok(rows>lastRows);lastRows=rows;},onRasterized(){rasterized++;},
    onWorkingBytes(bytes){assert.ok(Number.isSafeInteger(bytes)&&bytes>=0);current=bytes;peak=Math.max(peak,bytes);observations++;}});
  const expected=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)expected.set(pixel(x,y),(y*width+x)*4);demultiplySvgRgba(expected);
  assert.deepEqual(decodePng(parts,width,height),Buffer.from(expected));assert.equal(peakLive,1);assert.equal(live,0);assert.equal(boxReleased,1);assert.equal(rasterized,1);
  assert.equal(observation.renderedViewports,4);assert.equal(observation.releasedViewports,4);assert.equal(observation.completedRows,height);assert.equal(lastRows,height);
  assert.ok(boxes.every(value=>value.height<=160));assert.ok(observation.maximumRgbaCopyBytes<=width*160*4);
  assert.equal(observation.generalFilterSupportClaimed,false);
  assert.equal(current,0);assert.equal(observation.currentExplicitBufferBytes,0);assert.equal(observation.png.currentExplicitBufferBytes,0);
  assert.equal(observation.peakExplicitBufferBytes,peak);assert.ok(peak>observation.maximumRgbaCopyBytes);assert.ok(observations>4);
});
test("explicit buffer telemetry returns to zero after real synthetic pipeline write rejection and cancellation",{timeout:10000},async()=>{
  for(const mode of ["write","cancel"]){
    let current=0,peak=0,writes=0,released=0,rows=0;
    const failure=new Error("synthetic "+mode),box={x:0,y:0,width:16,height:200,free(){}};
    const renderer={getBBox(){return box;},cropByBBox(){},render(){return {width:16,height:box.height,get pixels(){return new Uint8Array(16*box.height*4).fill(255);},free(){released++;}};}};
    const observation=svgStripPilotObservation();
    await assert.rejects(runPrivateSvgStripPilot({renderer,width:16,height:200,observation,
      assertActive(){if(mode==="cancel"&&rows>0)throw failure;},
      async write(){if(++writes===3&&mode==="write")throw failure;},onRows(n){rows=n;},onRasterized(){},
      onWorkingBytes(bytes){current=bytes;peak=Math.max(peak,bytes);}}),error=>error===failure);
    assert.ok(peak>0);assert.ok(released>0);assert.equal(current,0);
    assert.equal(observation.currentExplicitBufferBytes,0);assert.equal(observation.png.currentExplicitBufferBytes,0);
  }
});
test("native pixel failure survives both image and BBox cleanup errors",{timeout:10000},async()=>{
  const primary=new WebAssembly.RuntimeError("mock native primary");let imageReleased=0,boxReleased=0;
  const box={x:0,y:0,width:1,height:1,free(){boxReleased++;throw new Error("mock bbox cleanup");}};
  const renderer={getBBox(){return box;},cropByBBox(){},render(){return{width:1,height:1,get pixels(){throw primary;},free(){imageReleased++;throw new Error("mock image cleanup");}};}};
  await assert.rejects(runPrivateSvgStripPilot({renderer,width:1,height:1,observation:svgStripPilotObservation(),assertActive(){},async write(){},onRows(){},onRasterized(){}}),error=>error===primary);
  assert.equal(imageReleased,1);assert.equal(boxReleased,1);
});
test("private worker overlay reverses to the entire pinned source and changes only SVG block plus writer URL resolution",()=>{
  const worker=archive("workers/conversion.worker.ts"),bridge=archive("workers/random-access-destination.ts");
  const result=makeSvgStripWorker(worker,bridge,"/assets/direct-file-writer.worker-Cd6e6fgR.js");
  assert.equal(result.proof.workerWholeSourceReversed,true);assert.equal(result.proof.bridgeOnlyUrlResolutionChanged,true);
  assert.match(result.generated,/new RegExp\(`/);assert.match(result.generated,/runPrivateSvgStripPilot\(\{renderer/);
  assert.match(result.generated,/resvgInitialization \?\?= initResvgWasm/);assert.match(result.generated,/releaseSvgRendererObjects/);
  assert.match(result.generated,/onWorkingBytes: bytes => \{ metrics.imageWorkingBytes = bytes;/);
  assert.throws(()=>makeSvgStripWorker(Buffer.concat([worker,Buffer.from("\n")]),bridge,"/assets/direct-file-writer.worker-Cd6e6fgR.js"));
});
test("80/128-row private workers change only the row constant in their archived helper and observe actual Wasm after every viewport",async()=>{
  const writerRuntime=await createOwnedRuntimeScratch("svg-reproduced-qualification-");
  let writer;
  try { writer=await buildArchivedViteWriter(writerRuntime); } finally { await writerRuntime.close(); }
  for(const centralRows of [80,128]){
  const runtime=await createOwnedRuntimeScratch("svg-reproduced-qualification-");
  try{
    const pin=await buildSvgStripWorker({root:process.cwd(),runtime,centralRows,readArchivedSource:archive,readArchivedWriter:async()=>writer});
    const changed=gunzipSync(Buffer.from(pin.generatedSourceArchives.viewportHelper.gzipBase64,"base64")).toString();
    const original=archive("lib/private-svg-strip-pilot.ts").toString();
    assert.equal(changed.replace(`export const SVG_PILOT_ROWS = ${centralRows};`,"export const SVG_PILOT_ROWS = 64;"),original);
    const worker=gunzipSync(Buffer.from(pin.generatedSourceArchives.worker.gzipBase64,"base64")).toString();
    assert.match(worker,/onViewport: \(\) => observeSvgMemory\(metrics, "rasterized", getInitializedResvgMemory\(\)\)/);
    assert.deepEqual(pin.writer,{url:"/assets/direct-file-writer.worker-Cd6e6fgR.js",bytes:1765,sha256:"b4feabf1df1d40cbf39236cbf5cb6b9b9d027d83b470323a2d42d3cb2618286c"});
    assert.equal(pin.centralRows,centralRows);assert.equal(pin.publicPromotion,false);assert.equal(pin.historicalSourceOnly,true);
    await assert.rejects(buildSvgStripWorker({root:process.cwd(),runtime,centralRows:129}));
    await assert.rejects(buildSvgStripWorker({root:process.cwd(),runtime,readArchivedWriter:async()=>writer}),/requires the archived worker module closure/);
  }finally{await runtime.close();}
  }
});
