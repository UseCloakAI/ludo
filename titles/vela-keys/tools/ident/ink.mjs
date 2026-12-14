// Standalone SVG signs shared with the film set.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {BRANDS} from "../../lowtide/game/city/brands.js";
const ink="#111326";
const fill=c=>c;
const edge=(c,w)=>c?' stroke="'+fill(c)+'" stroke-width="'+w+'"':'';
export const circle=(x,y,r,c=ink,s,w=2)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill(c)+'"'+edge(s,w)+'/>';
export const box=(x,y,w,h,c,r=0,s,b=2)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill(c)+'"'+edge(s,b)+'/>';
export const g=(s,x=0,y=0,k=1,a=0,ky=k,alpha=1)=>'<g transform="translate('+x+' '+y+') rotate('+a+') scale('+k+' '+ky+')" opacity="'+alpha+'">'+s+'</g>';
export const label=(s,x,y,h,c,w,font="Liberation Sans",opt="")=>'<text x="'+x+'" y="'+y+'" font-family="'+font+'" font-size="'+h+'" text-anchor="middle" font-weight="900" fill="'+fill(c)+'" textLength="'+w+'" lengthAdjust="spacingAndGlyphs" '+opt+'>'+s+'</text>';
export const svg=(s,view="-800 -450 1600 900")=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view+'" stroke-linejoin="round" stroke-linecap="round">'+s+'</svg>';
export function sign(id) {
  const b=BRANDS[id], a=b.accent, f=b.ink;
  const mark='<path fill-rule="evenodd" fill="'+a+'" d="'+b.mark+'"/>';
  const body=box(-162,-53,324,106,ink,18,ink,6)+box(-160,-58,320,104,b.ground,16,a,4)+
    box(-153,-51,306,90,"none",11,f,1.6)+g(mark,-143,-38,1)+
    label(b.lines[0],34,-2,35,f,205,"Liberation Sans",'font-style="italic"')+
    label(b.lines[1].split("").join(" "),34,25,19,a,Math.min(153,b.line.length*17))+
    [-146,146].map(x=>circle(x,-4,2.8,a)).join("");
  return body;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  for(const id of Object.keys(BRANDS))
    writeFileSync(new URL('./signs/'+id+'.svg',import.meta.url),svg(sign(id),"-168 -64 336 128"));
}
