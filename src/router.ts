import { IncomingMessage, ServerResponse } from 'http';
import { pathCompiler, pathMatcher, pathToRE } from './match';

export { pathCompiler, pathMatcher, pathToRE };

export default class Router<Request extends IncomingMessage = IncomingMessage, Response extends ServerResponse<IncomingMessage> = ServerResponse<IncomingMessage>>
{
    constructor()
    {

    }

    public handles( method: string, path: string ): boolean
    {
        return false;
    }

    public handle( method: string, path: string, handler: ( request: Request, response: Response ) => Promise<void> )
    {

    }
}