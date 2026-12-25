import assert from 'node:assert/strict';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
import {runAppSlice} from '../production-smoke-contract.mjs';

export function verifyInfoModal(app) {
  const dom=new JSDOM('<body><button data-info-tip="probe">Info</button></body>',{pretendToBeVisual:true});
  const {window}=dom,document=window.document;
  try {
    const trigger=document.querySelector('button');trigger.focus();
    const context=vm.createContext({window,document,infoTips:{probe:{title:'Probe',body:'Test explanation'}},openInfoTip:null,escapeHTML:String,WeakMap});
    const {cgaOpenInfoTip}=runAppSlice(app,'const cgaModalState =','// Compatibility for callers',context,['cgaOpenInfoTip']);
    cgaOpenInfoTip('probe',trigger);
    const dialog=document.querySelector('dialog#cga-info-modal.cga-modal[aria-modal="true"]');
    assert.ok(dialog?.hasAttribute('open'),'Info modal did not open');
    assert.equal(dialog.getAttribute('aria-labelledby'),'cga-info-title');
    assert.equal(dialog.querySelector('.cga-modal-body').textContent,'Test explanation');
    const x=dialog.querySelector('.cga-modal-head button.cga-modal-x[data-cga-modal-close][aria-label]');
    const footer=dialog.querySelector('.cga-modal-foot button[data-cga-modal-close]');
    assert.ok(x,'Info modal is missing its visible accessible X');
    assert.equal(footer?.textContent,'Got it');
    x.click();
    assert.equal(document.querySelector('#cga-info-modal'),null,'X did not dismiss modal');
    assert.equal(document.activeElement,trigger,'Modal failed to restore focus');
    cgaOpenInfoTip('probe',trigger);
    document.querySelector('#cga-info-modal .cga-modal-foot button').click();
    assert.equal(document.querySelector('#cga-info-modal'),null,'Got it failed to dismiss modal');
    assert.equal(document.body.classList.contains('cga-modal-open'),false,'Dismissal left scroll locked');
  } finally {window.close();}
}
