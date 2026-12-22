import assert from "node:assert/strict";
import { openAsBlob } from "node:fs";
import test from "node:test";
import { inspectSimpleChapters, verifyAvcChapterSource, CHAPTER_READ_LIMIT } from "../lib/mkv-avc-chapters.ts";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { chapterSliceReader, checkRawChapterFile } from "../scripts/lib/avc-chapter-stress.mjs";

test("preflight retains full 64-bit offsets across short reads and rejects premature EOF",async()=>{
  const size=5415516918;
  const calls=[];
  const reader=chapterSliceReader({async read(bytes,offset,count,position){
    calls.push(position);
    const bytesRead=Math.min(count,5);
    bytes.fill(42,offset,offset+bytesRead);
    return {bytesRead};
  }},size);
  assert.equal(reader.size,size);
  assert.ok(new Uint8Array(await reader.slice(size-12,size).arrayBuffer()).every(n=>n===42));
  assert.deepEqual(calls,[size-12,size-7,size-2]);
  assert.throws(()=>reader.slice(0,131073));
  assert.throws(()=>reader.slice(size-1,size+1));
  const empty=chapterSliceReader({read:async()=>({bytesRead:0})},size);
  await assert.rejects(empty.slice(size-1,size).arrayBuffer(),/Incomplete/);
  const real=await checkRawChapterFile("fixtures/media/complex-remux-source.mkv",780989);
  assert.deepEqual(real.chapters,{count:2,endMs:4000});
});

const hex = value => Buffer.from(value,"hex");
function element(id,...fields) {
  const data=Buffer.concat(fields), size=data.length;
  assert.ok(size<16383);
  return Buffer.concat([hex(id),size<127 ? Buffer.from([0x80+size]) : Buffer.from([0x40+(size>>8),size&255]),data]);
}
const one=hex("01"), zero=hex("00");
const display=element("80",element("85",Buffer.from("Δ")));
const atom=(extras=[],title=display)=>element("b6",element("73c4",one),element("91",zero),
  element("92",hex("77359400")),title,...extras);
const list=(...items)=>element("45b9",...items);
const chapters=element("1043a770",list(atom()));
const cluster=element("1f43b675",Buffer.alloc(512));
const wrap=(...children)=>new Blob([element("1a45dfa3"),element("18538067",...children)]);
const inspect=(file,declared=true)=>verifyAvcChapterSource(file,declared,()=>{});

test("one flat edition only: never turn disabled or hidden chapters into ordinary markers",()=>{
  const valid=list(element("45db",one),element("45bd",zero),element("45dd",zero),
    atom([element("98",zero),element("4598",one)]));
  assert.deepEqual(inspectSimpleChapters(valid),{count:1,endMs:2000});
  for(const invalid of [
    list(element("45bd",one),atom()), list(element("45dd",one),atom()),
    list(atom([element("98",one)])), list(atom([element("4598",zero)])),
    list(atom([atom()])), list(atom([display])), list(atom([element("6e67",Buffer.alloc(16))])),
    list(atom([element("91",zero)])),list(atom([element("8f",one)])),
    list(atom([],element("80",element("85",hex("e080"))))),
    list(atom([],element("80",element("85",hex("610062"))))),
    list(atom([],element("80",element("85",Buffer.alloc(256,65))))),
    Buffer.concat([valid,valid]), valid.subarray(0,-1), Buffer.alloc(128*1024+1)
  ]) assert.throws(()=>inspectSimpleChapters(invalid),/verify simple MKV chapters/);
});

test("skip media and reject fake chapter pointers, late elements and disagreeing UI observations",async()=>{
  const index=element("114d9b74",element("4dbb",element("53ab",hex("1043a770")),element("53ac",zero)));
  const tag=element("1254c367",element("7373",element("63c0",element("63c4",one))));
  for(const f of [wrap(index,chapters,cluster),wrap(chapters,cluster,chapters),wrap(cluster,chapters),
    wrap(chapters,tag,cluster),wrap(chapters,chapters,cluster),wrap(chapters),wrap(cluster),
    new Blob([wrap(chapters,cluster),hex("ff")])]) await assert.rejects(inspect(f),/verify simple/);
  await assert.rejects(inspect(wrap(chapters,cluster),false),/verify simple/);
  await assert.rejects(inspect(wrap(cluster,chapters),false),/verify simple/);
  const valid=wrap(chapters,cluster);
  const result=await inspect(valid);
  assert.equal(result.chapters.count,1);
  assert.ok(result.inspectedBytes<100);
  let ticks=0;
  await assert.rejects(verifyAvcChapterSource(valid,true,()=>{if(++ticks===3)throw Error("cancel");}),/cancel/);
  assert.equal(ticks,3);
});

test("bound actual random reads and retain no title strings on the four original fixtures",async()=>{
  for(const stem of ["remux-source","complex-remux-source","within-test-h264-bframes","within-test-h264-bframes-positive"]) {
    const file=await openAsBlob("fixtures/media/"+stem+".mkv");
    const source=await inspectMediaSource(file,"mkv");
    let requested=0;
    const counted={size:file.size,slice(a,b){
      assert.ok(a>=0 && b<=file.size && b>a && b-a<=128*1024);
      requested+=b-a;
      return file.slice(a,b);
    }};
    const facts=await inspect(counted,!!source.chapters);
    assert.equal(facts.inspectedBytes,requested);
    assert.ok(requested<=CHAPTER_READ_LIMIT && requested<1024);
    assert.deepEqual(facts.chapters,stem==="remux-source"?undefined:{count:2,endMs:4000});
  }
});
