c=0
while c<10:
    x=input("Number: ")
    try:
        n=float(x)
    except ValueError:
        print("Invalid input")
        continue
    if n>0:print("positive")
    elif n<0:print("negative")
    else:print("zero")
    c=c+1
