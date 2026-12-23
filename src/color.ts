// Copyright (c) 2024-2026 by Beardon Services, Inc.

import _ from 'lodash';
import chalk from 'chalk';
import { stripVTControlCharacters } from 'node:util';

import * as colorMappings from './mappings/color_mappings.js';
import * as enums from './enums.js';

const { chalkLayers: cl, chalkFormats: cf, hexColors: hc } = enums;

type RgbColor = { r: number; g: number; b: number };
type ColorStyle = { format: string; fore?: number | string | RgbColor | null; back?: number | string | RgbColor | null };
type ColorMapping = { match: string; style: ColorStyle };
type HslValues = { h: number; s: number; l: number };
type HslOptions = { hue?: [number, number]; saturation?: [number, number]; lightness?: [number, number] };

function chalkAnsi(ansiColor: number, layer: string = cl.FOREGROUND, string: string): string {
    if (!string) return '';
    if (!ansiColor) return string;
    switch (layer) {
        case cl.BACKGROUND: return `\x1B[${ ansiColor }m${ string }\x1B[49m`;
        case cl.FOREGROUND: return `\x1B[${ ansiColor }m${ string }\x1B[39m`;
        default: return string;
    }
}

function chalkHex(hexColor: string, layer: string = cl.FOREGROUND, string: string): string {
    if (!string) return '';
    if (!hexColor) return string;
    hexColor = (hexColor[ 0 ] === '#') ? hexColor : `#${ hexColor }`;
    switch (layer) {
        case cl.BACKGROUND: return chalk.bgHex(hexColor)(string);
        case cl.FOREGROUND: return chalk.hex(hexColor)(string);
        default: return string;
    }
}

function chalkHttpStatuses(statusCode: number, string: string | number | null = null): string | number {
    if (!string) string = statusCode;
    const colorMap = _.find(colorMappings.httpStatusColors, (httpStatusColor) => httpStatusColor.range.includes(statusCode));
    if (!colorMap || !colorMap.style) return string;
    let chalkedMatch = string;
    if (colorMap.style.fore) chalkedMatch = `\x1B[${ colorMap.style.fore }m${ string }\x1B[39m`;
    return chalkedMatch;
}

function chalkLdapStatuses(statusCode: number, string: string | number | null = null): string | number {
    if (!string) string = statusCode;
    const colorMap = _.find(colorMappings.ldapStatusColors, (ldapStatusColor) => ldapStatusColor.range.includes(statusCode));
    if (!colorMap || !colorMap.style) return string;
    let chalkedMatch = string;
    if (colorMap.style.fore) chalkedMatch = `\x1B[${ colorMap.style.fore }m${ string }\x1B[39m`;
    return chalkedMatch;
}

function chalkLogLevel(logLevel: string, string: string | null = null): string {
    return chalkMatch(logLevel, string, colorMappings.logLevelColors);
}

function chalkMatch(match: string, string: string | null, colorsMap: ColorMapping[]): string {
    if (!string) string = match;
    const colorMap = _.find(colorsMap, { match });
    if (!colorMap || !colorMap.style) return string;
    return chalkTarget(string, colorMap.style);
}

function chalkLdapOperation(verb: string, string: string | null = null): string {
    return chalkMatch(verb, string, colorMappings.ldapOperationColors);
}

function chalkHttpVerbs(verb: string, string: string | null = null, replaceGlobal: boolean = false): string {
    if (!string) string = verb;
    return chalkViaColorMap(verb, string, colorMappings.httpVerbColors, replaceGlobal);
}

function chalkPackage(packageName: string, string: string | null = null): string {
    if (!string) string = packageName;
    let colorMap = _.find(colorMappings.packageColors, { match: packageName });
    if (!_.isObject(colorMap) || !_.isObject(colorMap.style)) {
        colorMap = _.find(colorMappings.packageColors, (pc) => !!pc.matchPartial && packageName.toLowerCase().includes(pc.match.toLowerCase()));
        if (!_.isObject(colorMap) || !_.isObject(colorMap.style)) return chalkTarget(string, { format: cf.HEX, fore: hc.BEARDON_RED, back: null });
    }
    return chalkTarget(string, colorMap.style);
}

function chalkRgb(redColor: number, greenColor: number, blueColor: number, layer: string = cl.FOREGROUND, string: string): string {
    if (!string) return '';
    if (!redColor || !greenColor || !blueColor) return string;
    switch (layer) {
        case cl.BACKGROUND: return chalk.bgRgb(redColor, greenColor, blueColor)(string);
        case cl.FOREGROUND: return chalk.rgb(redColor, greenColor, blueColor)(string);
        default: return string;
    }
}

function chalkTarget(target: string, style: ColorStyle | null): string {
    if (!style) return target;
    const fore = style.fore;
    const back = style.back;
    switch (style.format) {
        case cf.ANSI: return chalkAnsi(back as number, cl.BACKGROUND, chalkAnsi(fore as number, cl.FOREGROUND, target));
        case cf.HEX: return chalkHex(back as string, cl.BACKGROUND, chalkHex(fore as string, cl.FOREGROUND, target));
        case cf.RGB: {
            const foreground = fore as RgbColor;
            const background = back as RgbColor;
            return chalkRgb(background.r, background.g, background.b, cl.BACKGROUND, chalkRgb(foreground.r, foreground.g, foreground.b, cl.FOREGROUND, target));
        }
        default: return target;
    }
}

function chalkViaColorMap(match: string, target: string, colorsMap: ColorMapping[], replaceGlobal: boolean = true): string {
    function fixPattern(pattern: string): string {
        return _.isString(pattern) ? pattern.replace(/([.?*+^$[\]\\(){}|-])/g, '\\$1') : pattern;
    }
    if (!match || !_.isString(match) || !target || !_.isString(target) || !_.isObject(colorsMap)) return target;
    const cleanMatch = match.replace(/[^A-Z]/g, '');
    const colorMap = _.find(colorsMap, { match: cleanMatch });
    if (!colorMap || !colorMap.style) return target;
    const flags = replaceGlobal ? 'g' : '';
    const re = new RegExp(fixPattern(match), flags);
    if (!target.match(re)) return target;
    return target.replace(re, chalkTarget(cleanMatch, colorMap.style));
}

// adapted from https://stackoverflow.com/a/44134328
function hslToHex(hue: number, saturation: number, lightness: number): string {
    lightness /= 100;
    const a = saturation * Math.min(lightness, 1 - lightness) / 100;
    const convert = (n: number): string => {
        const k = (n + hue / 30) % 12;
        const color = lightness - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, '0'); // convert to Hex and prefix "0" if needed
    };
    return `#${ convert(0) }${ convert(8) }${ convert(4) }`;
}

// adapted from https://gist.github.com/0x263b/2bdd90886c2036a1ad5bcf06d6e6fb37
function stringToIdempotentHexColor(str: string, useHsl: boolean = true): string | number {
    if (useHsl) {
        const { h, s, l } = stringToIdempotentHslValues(str) as HslValues;
        return hslToHex(h, s, l);
    }
    let hash = 0;
    if (str.length === 0) return hash;
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
        hash = hash & hash;
    }
    let hexColor = '#';
    for (let i = 0; i < 3; i++) {
        let value = (hash >> (i * 8)) & 255;
        hexColor += (`00${ value.toString(16) }`).substring(-2);
    }
    return hexColor;
}

// adapted from https://gist.github.com/0x263b/2bdd90886c2036a1ad5bcf06d6e6fb37
function stringToIdempotentHslValues(str: string, hslOptions?: HslOptions): HslValues | number {
    function range(hash: number, min: number, max: number): number {
        const diff = max - min;
        const x = ((hash % diff) + diff) % diff;
        return x + min;
    }

    hslOptions = hslOptions || { };
    const hueRange = hslOptions.hue || [ 0, 360 ];
    const saturationRange = hslOptions.saturation || [ 75, 100 ];
    const lightnessRange = hslOptions.lightness || [ 40, 60 ];

    let hash = 0;
    if (!str || str.length === 0) return hash;
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
        hash = hash & hash;
    }

    const hue = range(hash, hueRange[ 0 ], hueRange[ 1 ]);
    const saturation = range(hash, saturationRange[ 0 ], saturationRange[ 1 ]);
    const lightness = range(hash, lightnessRange[ 0 ], lightnessRange[ 1 ]);

    return { h: hue, s: saturation, l: lightness };
}

function stripChalk(str: string): string {
    return stripVTControlCharacters(str);
}

export {
    chalkHex,
    chalkHttpStatuses,
    chalkHttpVerbs,
    chalkLdapStatuses,
    chalkLdapOperation,
    chalkLogLevel,
    chalkPackage,
    chalkTarget,
    stringToIdempotentHexColor,
    stripChalk,
};
