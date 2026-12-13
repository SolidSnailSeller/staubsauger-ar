// Gemeinsame Werte und der Spielzustand S, den alle Bausteine lesen und ändern.
import * as THREE from 'three';
import {loadSettings} from '../settings.js';
// Wiedergabe einer aufgezeichneten Saugrunde (?replay): Spielwerte kommen aus der Aufnahme
const REPLAY = new URLSearchParams(location.search).has('replay') ? (() => { try { return JSON.parse(sessionStorage.getItem('saugArReplay')); } catch(e) { return null; } })() : null;
const CFG = REPLAY ? {...loadSettings(), ...REPLAY.cfg} : loadSettings();
// Nur Bewegen und Saugen: Raum über die Ränder ablaufen (oder Ecken antippen / Raum laden), dann saugen.
// FREE = ohne Raum saugen (Fläche entsteht beim Saugen, Anzeige in m²). Monster kommen später neu dazu.

const $ = id => document.getElementById(id);
const startBtn = $('start'), msg = $('msg'), hud = $('hud'), statusEl = $('status');
// ---------- Zustand ----------
const CELL = CFG.cellCm / 100; // Rastergröße (Standard 1 cm, einstellbar)
const PASS_GAP = CFG.passGap;       // ms: so lange weg, dann zählt das nächste Drüberfahren als neuer Durchgang
// Düsenpunkt: 'calib' = eingemessene Lage der Bürste zum Handy, 'look' = wo die Kamera hinzeigt, 'below' = senkrecht unter dem Handy
const CALIB_KEY = 'saugArDuese';
const hitPos = new THREE.Vector3();
const S = {
  FREE: false,             // ohne Raum saugen (Fläche entsteht beim Saugen, Anzeige in m²)
  phase: 'search',         // search -> corners -> clean, dazu walk, walkPreview, marker
  floorY: null,            // Bodenhöhe
  corners: [],             // {x,z}
  grid: null,              // Raum-Raster {minX,minZ,cols,rows,inside,painted,passes,seen,total,done,thor,even,over,tex,ctx,img,mesh}
  free: null,              // Kacheln beim Saugen ohne Raum
  testMode: false,
  brushR: 0.15,            // Radius = halbe Düsenbreite
  calib: (() => { try { const c = JSON.parse(localStorage.getItem(CALIB_KEY)); return c && [c.x, c.y, c.z].every(v => typeof v === 'number' && isFinite(v)) ? c : null; } catch(e) { return null; } })(),
  aimMode: 'look',
  calibWait: false,
  hitSource: null, session: null, hitOk: false,
  now: 0,                  // Zeit des aktuellen Bildes (ms)
  markerMode: null, camAccess: false, glBinding: null, camFb: null, markerStart: 0,
  replaying: false, noIdle: false,
  uiWokeAt: -1e9,
  paused: false,           // Pause auf der Blick-Karte: Düse malt nicht
};
// Aktionen, die nicht über einen normalen Klick laufen (Pause, Ende): für das Abspielen von Aufnahmen
const ACTIONS = {};
S.aimMode = S.calib ? 'calib' : 'look';
export {REPLAY, CFG, $, startBtn, msg, hud, statusEl, CELL, PASS_GAP, CALIB_KEY, hitPos, S, ACTIONS};
