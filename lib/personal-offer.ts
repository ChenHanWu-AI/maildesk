import offer from "./offer.json";
import {escapeHtml} from "./template";

export function renderOffer(a:{greeting:string;intro:string;closing:string}){
 return offer.replace(/GREETING_SLOT|INTRO_SLOT|CLOSE_SLOT/g,key=>
   escapeHtml(key==="GREETING_SLOT"?a.greeting:key==="INTRO_SLOT"?a.intro:a.closing));
}
