const MAX_CLIP_BYTES=1_200_000;

/** Check container metadata before making a generated, silent preview public. */
export function validateMotionVideo(value:unknown,expectedSide?:number):{bytes:Buffer;type:string}{
  if(typeof value!=='string'||value.length>Math.ceil(MAX_CLIP_BYTES*4/3)+64)throw new Error('Choose a valid animated preview.');
  const match=/^data:video\/(webm|mp4);base64,([A-Za-z0-9+/]+=*)$/.exec(value);
  if(!match)throw new Error('Choose a WebM or MP4 animated preview.');
  const bytes=Buffer.from(match[2],'base64');if(bytes.length<64||bytes.length>MAX_CLIP_BYTES)throw new Error('Choose a smaller animated preview.');
  let width=0,height=0,video=false,audio=false;
  if(match[1]==='webm'){
    if(bytes.readUInt32BE(0)!==0x1a45dfa3)throw new Error('Choose a valid WebM preview.');
    let documentType='';
    function integer(start:number,length:number){let value=0;for(let index=0;index<length;index++)value=value*256+bytes[start+index];return value;}
    function vint(start:number,id=false){const first=bytes[start];if(!first)throw new Error('Choose a valid WebM preview.');let length=1,mask=128;while(!(first&mask)){length++;mask>>=1;}if(length>8||start+length>bytes.length)throw new Error('Choose a valid WebM preview.');let value=id?first:first&(mask-1);let unknown=!id&&value===mask-1;for(let index=1;index<length;index++){value=value*256+bytes[start+index];unknown&&=bytes[start+index]===255;}return {length,value,unknown};}
    function walk(start:number,end:number,depth=0){if(depth>6)return;for(let position=start;position<end;){const id=vint(position,true);const size=vint(position+id.length);const body=position+id.length+size.length,limit=size.unknown?end:body+size.value;if(limit>end||limit<=position)throw new Error('Choose a valid WebM preview.');
      if(id.value===0x4282)documentType=bytes.toString('ascii',body,limit);
      if(id.value===0x83){const type=integer(body,limit-body);video||=type===1;audio||=type===2;}
      if(id.value===0xb0)width=integer(body,limit-body);
      if(id.value===0xba)height=integer(body,limit-body);
      if([0x1a45dfa3,0x18538067,0x1654ae6b,0xae,0xe0].includes(id.value))walk(body,limit,depth+1);
      position=limit;
    }}
    walk(0,bytes.length);if(documentType!=='webm')throw new Error('Choose a valid WebM preview.');
  }else{
    if(bytes.toString('ascii',4,8)!=='ftyp')throw new Error('Choose a valid MP4 preview.');
    function walk(start:number,end:number,depth=0){if(depth>6)return;for(let position=start;position+8<=end;){let size=bytes.readUInt32BE(position),header=8;const type=bytes.toString('ascii',position+4,position+8);if(size===1){if(position+16>end)throw new Error('Choose a valid MP4 preview.');size=Number(bytes.readBigUInt64BE(position+8));header=16;}if(size===0)size=end-position;const body=position+header,limit=position+size;if(size<header||limit>end)throw new Error('Choose a valid MP4 preview.');
      if(type==='tkhd'&&limit-body>=8){width=bytes.readUInt32BE(limit-8)/65536;height=bytes.readUInt32BE(limit-4)/65536;}
      if(type==='hdlr'&&limit-body>=12){const handler=bytes.toString('ascii',body+8,body+12);video||=handler==='vide';audio||=handler==='soun';}
      if(type==='mvhd'&&limit-body>=24){const version=bytes[body],offset=body+(version===1?20:12),scale=bytes.readUInt32BE(offset);const duration=version===1?Number(bytes.readBigUInt64BE(offset+4)):bytes.readUInt32BE(offset+4);if(scale&&duration/scale>15)throw new Error('Choose an animated preview shorter than 15 seconds.');}
      if(['moov','trak','mdia','minf','stbl'].includes(type))walk(body,limit,depth+1);position=limit;
    }}walk(0,bytes.length);
  }
  if(!video||audio||width!==height||![384,768].includes(width)||(expectedSide!==undefined&&width!==expectedSide))throw new Error('Choose a silent animated preview with the correct gallery dimensions.');
  return {bytes,type:`video/${match[1]}`};
}

export function motionByteRange(value:string,length:number):{start:number;end:number}|null{
  const match=/^bytes=(\d*)-(\d*)$/.exec(value);if(!match||(!match[1]&&!match[2]))return null;
  const suffix=!match[1];
  if(suffix&&Number(match[2])<=0)return null;
  const start=suffix?Math.max(0,length-Number(match[2])):Number(match[1]);
  const end=suffix||!match[2]?length-1:Math.min(length-1,Number(match[2]));
  return Number.isSafeInteger(start)&&start>=0&&start<length&&end>=start?{start,end}:null;
}
