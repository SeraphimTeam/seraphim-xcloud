import type { BypassCountry } from '../core/settings';

export type Region = {
    name: string,
    shortName: string,
    displayName: string,
    baseUri: string,
    isDefault: boolean,
};

type LoginRegion = { name: string, baseUri: string, isDefault: boolean };

const KNOWN: Record<string, [string, string]> = {
    EASTUS: ['🇺🇸', 'East US'],
    EASTUS2: ['🇺🇸', 'East US 2'],
    NORTHCENTRALUS: ['🇺🇸', 'North Central US'],
    SOUTHCENTRALUS: ['🇺🇸', 'South Central US'],
    WESTUS: ['🇺🇸', 'West US'],
    WESTUS2: ['🇺🇸', 'West US 2'],
    WESTUS3: ['🇺🇸', 'West US 3'],
    MEXICOCENTRAL: ['🇲🇽', 'Mexico Central'],
    BRAZILSOUTH: ['🇧🇷', 'Brazil South'],
    CHILECENTRAL: ['🇨🇱', 'Chile Central'],
    JAPANEAST: ['🇯🇵', 'Japan East'],
    KOREACENTRAL: ['🇰🇷', 'Korea Central'],
    CENTRALINDIA: ['🇮🇳', 'Central India'],
    SOUTHINDIA: ['🇮🇳', 'South India'],
    AUSTRALIAEAST: ['🇦🇺', 'Australia East'],
    AUSTRALIASOUTHEAST: ['🇦🇺', 'Australia South East'],
    SWEDENCENTRAL: ['🇸🇪', 'Sweden Central'],
    UKSOUTH: ['🇬🇧', 'UK South'],
    WESTEUROPE: ['🇳🇱', 'West Europe'],
};

// sent as X-Forwarded-For on login so the service puts the account in that country
export const BYPASS_IPS: Record<Exclude<BypassCountry, 'off'>, string> = {
    br: '169.150.198.66',
    jp: '138.199.21.239',
    kr: '121.125.60.151',
    pl: '45.134.212.66',
    us: '143.244.47.65',
};

export const BYPASS_LABELS: Record<BypassCountry, string> = {
    off: 'Off',
    br: 'Brazil',
    jp: 'Japan',
    kr: 'Korea',
    pl: 'Poland',
    us: 'United States',
};

export function describeRegions(regions: LoginRegion[]): Region[] {
    const order = Object.keys(KNOWN);
    const rank = (name: string) => {
        const i = order.indexOf(name.toUpperCase());
        return i === -1 ? order.length : i;
    };

    return [...regions]
        .sort((a, b) => rank(a.name) - rank(b.name))
        .map(region => {
            const known = KNOWN[region.name.toUpperCase()];
            const host = /\/\/(\w+)\./.exec(region.baseUri)?.[1] ?? region.name;
            return {
                name: region.name,
                baseUri: region.baseUri,
                isDefault: region.isDefault,
                shortName: (known ? `${known[0]} ${host}` : host).toUpperCase(),
                displayName: known?.[1] ?? region.name,
            };
        });
}

export function isCloudLogin(url: string): boolean {
    return url.split('?')[0].endsWith('/v2/login/user') && !url.startsWith('https://xhome.');
}

export function pinRegion(login: { offeringSettings?: { regions?: LoginRegion[] } }, preferred: string): boolean {
    const regions = login.offeringSettings?.regions;
    const match = regions?.find(region => region.name === preferred);
    if (!match || !login.offeringSettings) {
        return false;
    }

    login.offeringSettings.regions = [{ ...match, isDefault: true }];
    return true;
}
