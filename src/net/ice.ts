type IceMessage = { candidate: string, messageType?: string, sdpMLineIndex?: string, sdpMid?: string };

const CANDIDATE = /^a=candidate:(\d+) (\d+) UDP (\d+) (\S+) (\d+) (.*)$/;

export function preferIpv6Candidates(candidates: IceMessage[]): IceMessage[] {
    const parsed = candidates
        .map(item => CANDIDATE.exec(item.candidate))
        .filter((match): match is RegExpExecArray => !!match)
        .map(([, , , , ip, port, rest]) => ({ ip, port, rest }));

    const ipv6First = [...parsed.filter(c => c.ip.includes(':')), ...parsed.filter(c => !c.ip.includes(':'))];

    const message = (candidate: string): IceMessage => ({ candidate, messageType: 'iceCandidate', sdpMLineIndex: '0', sdpMid: '0' });
    return [
        ...ipv6First.map((c, i) => message(`a=candidate:${i + 1} 1 UDP ${i === 0 ? 2130706431 : 1} ${c.ip} ${c.port} ${c.rest}`)),
        message('a=end-of-candidates'),
    ];
}

export function rewriteIceBody(body: { exchangeResponse?: string }): boolean {
    if (!body.exchangeResponse) {
        return false;
    }

    body.exchangeResponse = JSON.stringify(preferIpv6Candidates(JSON.parse(body.exchangeResponse)));
    return true;
}
