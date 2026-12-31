package studio.reartools;

public class EdgeSwipeTest {
  static void check(boolean b,String label){if(!b)throw new AssertionError(label);System.out.println("PASS "+label);}
  static boolean test(float x,float y,long ms,int fingers){
    EdgeSwipe g=new EdgeSwipe();g.start(940,320,10,976);
    return g.update(x,y,ms+10,fingers,true);
  }
  public static void main(String[] args){
    check(test(610,302,230,1),"intentional left swipe");
    check(!test(968,322,110,1),"right swipe preserved");
    check(!test(931,321,160,1),"tap ignored");
    check(!test(753,190,130,1),"diagonal ignored");
    check(!test(698,337,240,2),"multitouch ignored");
    check(!test(701,312,1400,1),"hold ignored");
    EdgeSwipe g=new EdgeSwipe();g.start(952,300,0,976);g.cancel();
    check(!g.update(520,310,300,1,true),"cancelled stroke ignored");
    g.start(952,300,0,976);g.update(900,350,50,2,false);
    check(!g.update(610,300,260,1,true),"multi-finger release cannot activate");
  }
}
