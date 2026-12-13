'use client';
import type {ReactNode} from 'react';
import {X} from 'lucide-react';
import * as Dialog from '../_components/ui/dialog';
import {Button} from '../_components/ui/button';
/** Unmounting the media on close stops playback; Radix owns Escape and focus trapping. */
export default function WorkshopDetail({open,onClose,onRestoreFocus,preview,children}:{open:boolean;onClose:()=>void;onRestoreFocus:()=>void;preview:ReactNode;children:ReactNode}){
 return <Dialog.Root open={open} onOpenChange={value=>{if(!value)onClose();}}><Dialog.Portal><Dialog.Overlay/><Dialog.Content className="workshop-detail" aria-describedby={undefined} onCloseAutoFocus={event=>{event.preventDefault();onRestoreFocus();}}><Dialog.Title className="sr-only">生成详情</Dialog.Title><Dialog.Close asChild><Button size="icon" aria-label="关闭生成详情" className="workshop-detail-close"><X/></Button></Dialog.Close><div className="workshop-detail-preview">{preview}</div><div className="workshop-detail-sidebar">{children}</div></Dialog.Content></Dialog.Portal></Dialog.Root>;
}
