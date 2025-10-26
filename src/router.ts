import { IncomingMessage, ServerResponse } from 'http';
import matchRoute from './match';

export { matchRoute };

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