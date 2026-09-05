import {useEffect} from 'react';
/** Keep keyboard focus in the topmost modal and restore it when that modal closes. */
export function ModalFocus(){
 useEffect(()=>{
  let current:HTMLElement|null=null,previous:HTMLElement|null=null;
  const selector='button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]';
  const change=()=>{const panels=document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');const next=panels.item(panels.length-1);if(next===current)return;if(next){previous=document.activeElement as HTMLElement;current=next;(next.querySelector<HTMLElement>(selector)||next).focus();}else{current=null;if(previous?.isConnected)previous.focus();}};
  const observer=new MutationObserver(change);observer.observe(document.body,{childList:true,subtree:true});
  const key=(event:KeyboardEvent)=>{if(!current || event.key!=='Tab')return;const elements=[...current.querySelectorAll<HTMLElement>(selector)].filter(e=>e.getClientRects().length);if(!elements.length){event.preventDefault();return;}const first=elements[0],last=elements.at(-1)!;if(event.shiftKey && (document.activeElement===first || !current.contains(document.activeElement))){event.preventDefault();last.focus();}else if(!event.shiftKey && (document.activeElement===last || !current.contains(document.activeElement))){event.preventDefault();first.focus();}};
  document.addEventListener('keydown',key);return()=>{observer.disconnect();document.removeEventListener('keydown',key);};
 },[]);return null;
}
