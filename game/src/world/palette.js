// DESIGN.md 4.1, one place.
import { hexRGB } from './mesher.js';
export const HEX = {
  skyZenith: '#6FA8DC', haze: '#D6E4EA', sun: '#FFF6E5', hemiSky: '#BFD9F0', hemiGround: '#686C68',
  grassNear: '#5E9A3F', grassMid: '#6FA24A', grassFar: '#8DB07A', treeA: '#2F6B34', treeB: '#3E7D3A', trunk: '#6B4F36',
  asphalt: '#5A5E62', worn: '#4E5256', shoulder: '#74777A', line: '#F2F2EE', yellow: '#E8B33A', rail: '#B8BEC4', post: '#8E959C',
};
export const C = Object.fromEntries(Object.entries(HEX).map(([k, v]) => [k, hexRGB(v)]));
