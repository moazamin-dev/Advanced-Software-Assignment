import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  const controller = new AppController(new AppService());

  it('reports a healthy service', () => {
    expect(controller.getHealth().status).toBe('ok');
  });

  it('answers the root route', () => {
    expect(controller.getHello()).toContain('PayLink');
  });
});
