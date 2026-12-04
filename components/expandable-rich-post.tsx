"use client";
import {useState} from "react";
import {RichPost} from "@/components/rich-post";

export function ExpandableRichPost({text,maxLength=340}:{text:string;maxLength?:number}){
 const [expanded,setExpanded]=useState(false);
 // Do not truncate raw formatting markup: it exposes [color=red] tags in the feed.
 const plainLength=text.replace(/\[\/?color(?:=(?:red|blue|green|purple|orange))?\]/gi,"").length;
 const long=plainLength>maxLength||text.split(/\r?\n/).length>7;
 return <div className="expandable-rich-post">
   <div className={long&&!expanded?"rich-post-clipped":undefined}><RichPost text={text}/></div>
   {long&&<button type="button" className="show-post-more" aria-expanded={expanded}
     onClick={()=>setExpanded(open=>!open)}>{expanded?"Show less":"Show more"}</button>}
 </div>;
}
