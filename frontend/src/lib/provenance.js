/**
 * Provenance: what the file says about itself, read straight from its bytes.
 *
 * Generators and editors often leave a trail the pixels don't show:
 *  - C2PA Content Credentials (OpenAI, Adobe Firefly, Google, Microsoft, Samsung, Leica…), whose actions
 *    name the IPTC digital source type, e.g. trainedAlgorithmicMedia for a generated image.
 *  - IPTC/XMP DigitalSourceType written by many AI tools and by "Made with AI" labelling.
 *  - Prompt text that Stable Diffusion front ends (AUTOMATIC1111, ComfyUI, InvokeAI, NovelAI, Fooocus) store in PNG chunks.
 *  - Software tags and XMP edit history from photo editors and face apps.
 *
 * Metadata is removed by most social apps and screenshots, and anyone can write it, so absence proves nothing
 * and presence is a strong hint rather than proof. Everything here is text search over the file's own bytes:
 * nothing is uploaded.
 */


import { VIT_AI, VIT_MAYBE } from './engine'

const MAX_SCAN = 8 * 1024 * 1024 // metadata sits near the start; very large files are only read this far, plus the tail

// IPTC NewsCodes digital source types (https://cv.iptc.org/newscodes/digitalsourcetype/)
const SOURCE_TYPES = {
  trainedAlgorithmicMedia: { kind: 'generated', text: 'made by a generative AI model' },
  compositeWithTrainedAlgorithmicMedia: { kind: 'ai-edit', text: 'edited with generative AI (part of it was generated)' },
  algorithmicallyEnhanced: { kind: 'edited', text: 'enhanced by an algorithm' },
  compositeSynthetic: { kind: 'edited', text: 'a composite that includes synthetic elements' },
  algorithmicMedia: { kind: 'generated', text: 'made by an algorithm without a camera' },
  digitalCreation: { kind: 'edited', text: 'created digitally, not captured by a camera' },
  composite: { kind: 'edited', text: 'a composite of several images' },
  screenCapture: { kind: 'other', text: 'a screen capture' },
  digitalCapture: { kind: 'camera', text: 'captured by a digital camera' },
  computationalCapture: { kind: 'camera', text: 'captured by a camera with computational processing' },
}

// Tools that only generate. Matched case-insensitively against generator and software fields.
const GENERATORS = [
  ['midjourney', 'Midjourney'], ['dall·e', 'DALL·E'], ['dall-e', 'DALL·E'], ['dalle', 'DALL·E'], ['gpt-4o', 'ChatGPT (GPT-4o)'],
  ['gpt image', 'GPT Image'], ['gpt-image', 'GPT Image'], ['chatgpt', 'ChatGPT'], ['openai', 'OpenAI'],
  ['firefly', 'Adobe Firefly'], ['imagen', 'Google Imagen'], ['gemini', 'Google Gemini'], ['nano banana', 'Nano Banana'],
  ['made with google ai', 'Google AI'], ['stable diffusion', 'Stable Diffusion'], ['stability ai', 'Stability AI'],
  ['novelai', 'NovelAI'], ['comfyui', 'ComfyUI'], ['invokeai', 'InvokeAI'], ['fooocus', 'Fooocus'], ['flux', 'FLUX'],
  ['ideogram', 'Ideogram'], ['leonardo.ai', 'Leonardo.Ai'], ['grok', 'Grok'], ['aurora', 'Grok Aurora'], ['bing image creator', 'Bing Image Creator'],
  ['designer', 'Microsoft Designer'], ['meta ai', 'Meta AI'], ['imagine with meta', 'Meta AI'], ['kling', 'Kling'], ['runway', 'Runway'],
  ['playground', 'Playground'], ['craiyon', 'Craiyon'], ['dreamstudio', 'DreamStudio'], ['nightcafe', 'NightCafe'], ['krea', 'Krea'], ['recraft', 'Recraft'],
]

// Editors and retouching apps: evidence of editing, not of generation.
const EDITORS = [
  ['photoshop', 'Adobe Photoshop'], ['lightroom', 'Adobe Lightroom'], ['gimp', 'GIMP'], ['affinity', 'Affinity Photo'], ['pixelmator', 'Pixelmator'],
  ['snapseed', 'Snapseed'], ['picsart', 'PicsArt'], ['facetune', 'Facetune'], ['faceapp', 'FaceApp'], ['remini', 'Remini'], ['meitu', 'Meitu'],
  ['beautyplus', 'BeautyPlus'], ['airbrush', 'AirBrush'], ['canva', 'Canva'], ['photopea', 'Photopea'], ['paint.net', 'Paint.NET'],
  ['capcut', 'CapCut'], ['lensa', 'Lensa'], ['reface', 'Reface'], ['magic eraser', 'Magic Eraser'], ['generative fill', 'Generative Fill'],
  ['imgflip', 'Imgflip meme generator'], ['kapwing', 'Kapwing'], ['inshot', 'InShot'], ['vsco', 'VSCO'], ['polarr', 'Polarr'],
]

const decoder = new TextDecoder('latin1')

async function readText(file) {
  if (file.size <= MAX_SCAN * 1.25) return decoder.decode(await file.arrayBuffer())
  const head = await file.slice(0, MAX_SCAN).arrayBuffer()
  const tail = await file.slice(file.size - 1024 * 1024).arrayBuffer()
  return decoder.decode(head) + decoder.decode(tail)
}

/** Text after a key, up to the next control/markup character, for software/generator fields. */
function fieldValues(text, re) {
  const out = []
  for (const m of text.matchAll(re)) out.push(m[1].trim())
  return out
}

const match = (list, value) => {
  const v = value.toLowerCase()
  return list.find(([k]) => (k.length <= 5 ? new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(v) : v.includes(k)))?.[1]
}

/**
 * @returns {Promise<{ verdict: 'generated'|'ai-edit'|'edited'|'camera'|null, findings: {kind, label, detail}[], c2pa: boolean, stripped: boolean }>}
 *   verdict is the strongest claim the metadata makes, or null when it makes none.
 */
export async function readProvenance(file) {
  const res = { verdict: null, findings: [], c2pa: false, stripped: true }
  if (!file?.size) return res
  let text
  try { text = await readText(file) } catch { return res }

  const seen = new Set()
  const add = (kind, label, detail) => {
    const k = kind + label
    if (seen.has(k)) return
    seen.add(k)
    res.findings.push({ kind, label, detail })
  }

  // C2PA manifests live in JUMBF boxes (JPEG APP11, PNG caBX, WebP/HEIF boxes). Labels and assertions are plain strings in the CBOR.
  if (/jumb[\s\S]{0,64}c2pa|c2pa\.(actions|claim|hash)/.test(text)) {
    res.c2pa = true
    const generator = fieldValues(text, /claim_generator(?:_info)?[\x00-\x20"a-z]{0,24}?([A-Za-z][\w .\-/()·]{2,60})/g)[0]
    add('info', 'Content Credentials (C2PA)', `The file carries a signed provenance record${generator ? `, written by “${generator}”` : ''}. DeepScan reads what it says but does not verify the signature.`)
    if (/c2pa\.created/.test(text) && !/c2pa\.opened/.test(text) && /trainedAlgorithmicMedia/.test(text)) add('generated', 'Credentials say: created by AI', 'The record’s “created” action names a generative model as the source.')
    if (/c2pa\.(edited|color_adjustments|cropped|filtered|placed|drawing|removed|resized)/.test(text)) add('edited', 'Credentials say: edited', 'The record lists editing actions after the image was made.')
  }

  // IPTC digital source type (XMP, or inside C2PA actions)
  for (const m of text.matchAll(/digitalsourcetype\/([A-Za-z]+)|DigitalSourceType[^A-Za-z]{1,6}(?:http[^"<\s]*\/)?([A-Za-z]+)/g)) {
    const t = SOURCE_TYPES[m[1] || m[2]]
    if (t && t.kind !== 'other') add(t.kind, `Source type: ${m[1] || m[2]}`, `The file declares itself ${t.text}.`)
  }

  // Prompt text stored by Stable Diffusion front ends in PNG tEXt/iTXt chunks or JPEG comments
  if (/(tEXt|iTXt)(parameters|prompt|workflow|Dream|sd-metadata|invokeai_metadata|Comment)\x00/.test(text) && /(Steps: \d+|Sampler|CFG scale|"class_type"|negative_prompt|"seed")/.test(text))
    add('generated', 'Generation settings in the file', 'The file stores a prompt and sampler settings, which image generators write and cameras never do.')
  else if (/Negative prompt:[\s\S]{0,4000}Steps: \d+/.test(text))
    add('generated', 'Generation settings in the file', 'The file stores a prompt and sampler settings, which image generators write and cameras never do.')

  // Software, creator tool, generator fields (EXIF Software is plain ASCII in the TIFF block; XMP is XML)
  const tools = [
    ...fieldValues(text, /<?(?:xmp:CreatorTool|tiff:Software|photoshop:Source|stEvt:softwareAgent)[=>"]+([^"<]{2,80})/g),
    ...fieldValues(text, /\x00(Adobe Photoshop[^\x00]{0,40}|GIMP[^\x00]{0,20}|Snapseed[^\x00]{0,20}|Picsart[^\x00]{0,20}|Midjourney[^\x00]{0,20}|Made with Google AI[^\x00]{0,20}|Canva[^\x00]{0,20}|Facetune[^\x00]{0,20})\x00/gi),
    ...fieldValues(text, /(?:Software|Generator|Credit|Model)\x00([^\x00]{2,60})\x00/g),
  ]
  for (const t of tools) {
    const g = match(GENERATORS, t)
    if (g) { add('generated', `Made with ${g}`, `A software field names “${t}”.`); continue }
    const e = match(EDITORS, t)
    if (e) add(/generative fill/i.test(e) ? 'ai-edit' : 'edited', `Saved by ${e}`, `A software field names “${t}”. Saving in an editor doesn’t mean the content was changed, but it was handled after capture.`)
  }
  if (/stEvt:action="(saved|converted|derived)"[\s\S]{0,400}Photoshop|xmpMM:History[\s\S]{0,2000}Photoshop/.test(text) && !seen.has('editedSaved by Adobe Photoshop'))
    add('edited', 'Edit history from Photoshop', 'The file’s XMP history records Photoshop sessions.')
  if (/Generative (Fill|Expand)|com\.adobe\.firefly|photoshop:GenerativeFill/i.test(text)) add('ai-edit', 'Generative Fill', 'The file records Adobe’s generative fill or expand, so part of it was generated.')

  // Camera EXIF (make + exposure) is the opposite signal, but only a weak one: anyone can copy it.
  const camera = /(Canon|NIKON|SONY|FUJIFILM|OLYMPUS|Panasonic|Apple|samsung|Google|HUAWEI|Xiaomi|OnePlus|LEICA)\x00/.test(text) && /Exif\x00\x00/.test(text)
  if (camera) add('camera', 'Camera metadata present', 'The file names a camera maker in its EXIF data. Anyone can copy these tags, so they don’t prove a camera took it.')

  res.stripped = !res.findings.length && !/Exif\x00\x00|<x:xmpmeta|http:\/\/ns\.adobe\.com\/xap/.test(text)

  const rank = ['generated', 'ai-edit', 'edited', 'camera']
  res.verdict = rank.find((k) => res.findings.some((f) => f.kind === k)) || null
  return res
}

/**
 * Strict verdict policy. DeepScan never gives a clean bill: the best a picture can get is "no traces found".
 * The bands (engine.VIT_AI, VIT_MAYBE) are set from DeepScan's test set so that none of its real photos, plain or
 * captioned as memes, is called generated, while as many generated pictures as possible are, or are flagged.
 *
 * @returns {{ verdict: 'ai'|'unclear'|'camera', why: string }}  'camera' is shown as "no traces found", never as real.
 */
export function decide(p, prov) {
  if (prov?.verdict === 'generated' || prov?.verdict === 'ai-edit') return { verdict: 'ai', why: prov.verdict }
  if (p >= VIT_AI) return { verdict: 'ai', why: 'pixels' }
  if (p >= VIT_MAYBE) return { verdict: 'unclear', why: 'weak' }
  if (prov?.verdict === 'edited') return { verdict: 'unclear', why: 'edited' }
  return { verdict: 'camera', why: 'none' }
}
